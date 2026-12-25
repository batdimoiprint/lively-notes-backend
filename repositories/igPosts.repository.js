const { QueryCommand: RawQueryCommand } = require("@aws-sdk/client-dynamodb");
const {
  ScanCommand,
  QueryCommand,
  GetCommand,
  BatchGetCommand,
  BatchWriteCommand,
} = require("@aws-sdk/lib-dynamodb");
const { client, docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  updateExisting,
  fromDynamoItem,
  toIso,
  chunk,
} = require("./repository.util.js");

// DynamoDB PK is the post url (the natural dedup key); the document id is
// carried in the "id" attribute. createdAt MUST be set on every insert or the item is invisible to the owner-createdAt-index GSI.

function ownerQuery(username) {
  return {
    TableName: TABLES.igPosts,
    IndexName: "owner-createdAt-index",
    KeyConditionExpression: "#owner = :owner",
    ExpressionAttributeNames: { "#owner": "ownerUsername" },
    ExpressionAttributeValues: { ":owner": username },
  };
}

// A post holds about 6KB of picture data, so this picks one by its key and
// reads only that post. Resolves to null when the accounts have no posts.
async function getRandomByUsernames(usernames) {
  const keys = await Promise.all(
    usernames.map((username) => {
      const query = ownerQuery(username);
      return fetchAll(QueryCommand, {
        ...query,
        ProjectionExpression: "#url",
        ExpressionAttributeNames: { ...query.ExpressionAttributeNames, "#url": "url" },
      });
    })
  );
  const urls = keys.flat();
  if (urls.length === 0) return null;
  const { url } = urls[Math.floor(Math.random() * urls.length)];
  const { Item } = await docClient.send(
    new GetCommand({ TableName: TABLES.igPosts, Key: { url } })
  );
  return fromDynamoItem(Item);
}

const PICTURES_KEPT_MS = 10 * 60 * 1000;
const INDEX_DELAY_MS = 10 * 1000;
const picturesByUsername = new Map();
let lastInsertAt = 0;

// [["#7A4B2A", 34], ...] in DynamoDB's own notation. Leaves out anything else.
function readShares(attribute) {
  return (attribute?.L ?? [])
    .filter(({ L: pair }) => pair?.[0]?.S && pair[1]?.N)
    .map(({ L: [name, share] }) => [name.S, Number(share.N)]);
}

// Goes around the document client, which takes more than half of the time that
// reading thousands of pictures costs.
async function loadPictures(username) {
  const { ExpressionAttributeValues, ...query } = ownerQuery(username);
  const pictures = [];
  let ExclusiveStartKey;
  do {
    const page = await client.send(
      new RawQueryCommand({
        ...query,
        ExpressionAttributeValues: { ":owner": { S: username } },
        ProjectionExpression: "#owner, #url, caption, cloudinaryPics",
        ExpressionAttributeNames: { ...query.ExpressionAttributeNames, "#url": "url" },
        ExclusiveStartKey,
      })
    );
    for (const post of page.Items) {
      for (const { M: picture = {} } of post.cloudinaryPics?.L ?? []) {
        pictures.push({
          public_id: picture.public_id?.S,
          secure_url: picture.secure_url?.S,
          colors: readShares(picture.colors),
          predominant: readShares(picture.predominant),
          postUrl: post.url.S,
          ownerUsername: post.ownerUsername.S,
          caption: post.caption?.S ?? "",
        });
      }
    }
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return pictures;
}

async function getPicturesByUsername(username) {
  const kept = picturesByUsername.get(username);
  if (kept && Date.now() - kept.readAt < PICTURES_KEPT_MS) return kept.pictures;

  const readAt = Date.now();
  const pictures = await loadPictures(username);
  // The index shows a new post a moment after it is stored, so a read from
  // around that time may lack it and is not kept.
  if (readAt - lastInsertAt > INDEX_DELAY_MS) {
    picturesByUsername.set(username, { pictures, readAt });
  }
  return pictures;
}

// Every picture of these accounts with its colors. Each page and each color of
// a search needs all of them, so a warm function keeps them for ten minutes.
// Posts that another instance stores in that time show up afterwards.
async function getPicturesByUsernames(usernames) {
  return (await Promise.all(usernames.map(getPicturesByUsername))).flat();
}

async function getNewestByUsername(username) {
  const { Items } = await docClient.send(
    new QueryCommand({
      ...ownerQuery(username),
      ScanIndexForward: false,
      Limit: 1,
    })
  );
  return fromDynamoItem(Items?.[0]);
}

async function getById(id) {
  // The table is keyed by url, not id; a filtered scan is fine at this
  // table's size (rare call, small dataset).
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.igPosts,
    FilterExpression: "#id = :id",
    ExpressionAttributeNames: { "#id": "id" },
    ExpressionAttributeValues: { ":id": String(id) },
  });
  return fromDynamoItem(items[0]);
}

const MAX_BATCH_ATTEMPTS = 6;

// Batch calls can succeed partially and hand back the throttled remainder;
// retry it with backoff until it drains, or throw.
async function sendBatch(Command, requestItems, remainderKey, onPage) {
  let RequestItems = requestItems;
  for (let attempt = 0; attempt < MAX_BATCH_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt));
    }
    const response = await docClient.send(new Command({ RequestItems }));
    onPage?.(response);
    RequestItems = response[remainderKey];
    if (!RequestItems || Object.keys(RequestItems).length === 0) return;
  }
  throw new Error(`DynamoDB batch still has ${remainderKey} after retries`);
}

async function getExistingUrls(urls) {
  const uniqueUrls = Array.from(
    new Set(
      urls
        .filter((value) => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean)
    )
  );
  if (uniqueUrls.length === 0) {
    return new Set();
  }

  const found = new Set();
  for (const batch of chunk(uniqueUrls, 100)) {
    await sendBatch(
      BatchGetCommand,
      {
        [TABLES.igPosts]: {
          Keys: batch.map((url) => ({ url })),
          ProjectionExpression: "#u",
          ExpressionAttributeNames: { "#u": "url" },
        },
      },
      "UnprocessedKeys",
      ({ Responses }) => {
        for (const item of Responses?.[TABLES.igPosts] || []) {
          found.add(item.url);
        }
      }
    );
  }
  return found;
}

async function insertPosts(posts) {
  if (posts.length === 0) {
    return { insertedCount: 0 };
  }

  const now = toIso(new Date());
  const items = posts.map((post) => ({ id: newId(), createdAt: now, ...post }));
  try {
    for (const batch of chunk(items, 25)) {
      await sendBatch(
        BatchWriteCommand,
        { [TABLES.igPosts]: batch.map((Item) => ({ PutRequest: { Item } })) },
        "UnprocessedItems"
      );
    }
  } finally {
    lastInsertAt = Date.now();
    picturesByUsername.clear();
  }

  return { insertedCount: items.length };
}

async function updateLikesCounts(posts) {
  const results = await Promise.all(
    posts.map((post) =>
      updateExisting(
        TABLES.igPosts,
        { url: post.url },
        { likesCount: post.likesCount }
      )
    )
  );
  return { updatedCount: results.filter(Boolean).length };
}

module.exports = {
  getRandomByUsernames,
  getPicturesByUsernames,
  getNewestByUsername,
  getById,
  getExistingUrls,
  insertPosts,
  updateLikesCounts,
};
