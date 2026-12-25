const {
  ScanCommand,
  QueryCommand,
  BatchGetCommand,
  BatchWriteCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  updateExisting,
  fromDynamoItem,
  fromDynamoItems,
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

async function getByUsername(username) {
  return fromDynamoItems(await fetchAll(QueryCommand, ownerQuery(username)));
}

async function getByUsernames(usernames) {
  const results = await Promise.all(usernames.map(getByUsername));
  return results.flat();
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
  for (const batch of chunk(items, 25)) {
    await sendBatch(
      BatchWriteCommand,
      { [TABLES.igPosts]: batch.map((Item) => ({ PutRequest: { Item } })) },
      "UnprocessedItems"
    );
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
  getByUsername,
  getByUsernames,
  getNewestByUsername,
  getById,
  getExistingUrls,
  insertPosts,
  updateLikesCounts,
};
