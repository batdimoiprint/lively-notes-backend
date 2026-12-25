// Local DynamoDB for development, so local work never touches the live tables.
//
//   node --env-file=.env.sample scripts/local-db.js seed    fresh sample data (login 123456)
//   node --env-file=.env.review scripts/local-db.js copy    one-way copy of the live tables
//
// Both write only to the DynamoDB Local container (see README). The container
// keeps a separate database per access key, so the two never mix.
const endpoint = process.env.AWS_ENDPOINT_URL_DYNAMODB || "";
const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
if (
  !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(endpoint) ||
  !["sample", "review", "test"].includes(accessKeyId)
) {
  console.error("Refusing to run: use .env.sample or .env.review (localhost endpoint, fake key).");
  process.exit(1);
}
// A profile exported in the shell would beat the fake key above. Dropping it
// before any client exists means these writes can never be signed for AWS.
delete process.env.AWS_PROFILE;

const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");
const {
  DynamoDBClient,
  CreateTableCommand,
  DeleteTableCommand,
  ListTablesCommand,
} = require("@aws-sdk/client-dynamodb");
const {
  DynamoDBDocumentClient,
  ScanCommand,
  BatchWriteCommand,
} = require("@aws-sdk/lib-dynamodb");
const { TABLES } = require("../db/dynamo.js");
const { chunk, newId } = require("../repositories/repository.util.js");
const calendarNotesRepository = require("../repositories/calendarNotes.repository.js");
const sample = require("./sample-data.js");

const local = DynamoDBDocumentClient.from(
  new DynamoDBClient({
    endpoint,
    credentials: { accessKeyId, secretAccessKey: accessKeyId },
  }),
  { marshallOptions: { removeUndefinedValues: true } }
);

const KEYS = {
  notes: { hash: "id", indexes: { "sectionId-order-index": ["sectionId", "order"] } },
  sections: { hash: "id" },
  todos: { hash: "id" },
  calendarNotes: {
    hash: "id",
    indexes: {
      "month-date-index": ["monthKey", "dateCreatedAt"],
      "pending-reminders-index": ["pendingPk", "pendingReminderAt"],
    },
  },
  jobApplications: { hash: "id" },
  settings: { hash: "id" },
  pushSubscriptions: { hash: "endpoint" },
  igPosts: { hash: "url", indexes: { "owner-createdAt-index": ["ownerUsername", "createdAt"] } },
  user: { hash: "id" },
  edenEntries: { hash: "id" },
  socketConnections: { hash: "id" },
};
// Real devices would get duplicate reminders from the local loop, and real
// sockets cannot be reached from here.
const NOT_COPIED = new Set(["pushSubscriptions", "socketConnections"]);
const NUMBER_KEYS = new Set(["order"]);

function keySchema([hash, range]) {
  return [
    { AttributeName: hash, KeyType: "HASH" },
    ...(range ? [{ AttributeName: range, KeyType: "RANGE" }] : []),
  ];
}

async function recreateTables() {
  const { TableNames } = await local.send(new ListTablesCommand({}));
  for (const [domain, { hash, indexes = {} }] of Object.entries(KEYS)) {
    const TableName = TABLES[domain];
    if (TableNames.includes(TableName)) {
      await local.send(new DeleteTableCommand({ TableName }));
    }
    const attributes = new Set([hash, ...Object.values(indexes).flat()]);
    const gsis = Object.entries(indexes).map(([IndexName, keys]) => ({
      IndexName,
      KeySchema: keySchema(keys),
      Projection: { ProjectionType: "ALL" },
    }));
    await local.send(
      new CreateTableCommand({
        TableName,
        BillingMode: "PAY_PER_REQUEST",
        KeySchema: keySchema([hash]),
        AttributeDefinitions: [...attributes].map((AttributeName) => ({
          AttributeName,
          AttributeType: NUMBER_KEYS.has(AttributeName) ? "N" : "S",
        })),
        ...(gsis.length ? { GlobalSecondaryIndexes: gsis } : {}),
      })
    );
  }
}

async function putAll(domain, items) {
  for (const batch of chunk(items, 25)) {
    await local.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLES[domain]]: batch.map((Item) => ({ PutRequest: { Item } })),
        },
      })
    );
  }
  console.log(`${domain}: ${items.length}`);
}

async function seed() {
  await recreateTables();
  const data = sample.build({ newId, passkeyHash: await bcrypt.hash("123456", 10) });
  for (const [domain, items] of Object.entries(data.tables)) {
    await putAll(domain, items);
  }
  // Goes through the repository so the derived index attributes are right.
  for (const note of data.calendarNotes) {
    await calendarNotesRepository.create(note);
  }
  console.log(`calendarNotes: ${data.calendarNotes.length}`);

  const vaultDir = path.resolve(__dirname, "..", process.env.VAULT_DIR);
  for (const [name, content] of Object.entries(data.vault)) {
    const file = path.join(vaultDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  console.log(`vault: ${Object.keys(data.vault).length} files in ${vaultDir}`);
}

async function copy() {
  const profile = process.env.LIVE_AWS_PROFILE;
  if (!profile) throw new Error("Set LIVE_AWS_PROFILE to the profile that can read the live tables.");
  const live = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: "ap-southeast-1",
      endpoint: "https://dynamodb.ap-southeast-1.amazonaws.com",
      profile,
    })
  );

  await recreateTables();
  for (const domain of Object.keys(KEYS)) {
    if (NOT_COPIED.has(domain)) continue;
    const items = [];
    let ExclusiveStartKey;
    do {
      const page = await live
        .send(new ScanCommand({ TableName: TABLES[domain], ExclusiveStartKey }))
        .catch((err) => {
          if (err.name !== "ResourceNotFoundException") throw err;
          console.log(`${domain}: no live table yet`);
          return {};
        });
      items.push(...(page.Items || []));
      ExclusiveStartKey = page.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    await putAll(domain, items);
  }
}

module.exports = { seed };

if (require.main === module) {
  const commands = { seed, copy };
  const run = commands[process.argv[2]];
  if (!run || (process.argv[2] === "copy") !== (accessKeyId === "review")) {
    console.error("Usage: seed with .env.sample, or copy with .env.review");
    process.exit(1);
  }
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
