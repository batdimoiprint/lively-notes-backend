const {
  ScanCommand,
  GetCommand,
  PutCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  sendIfConditionHolds,
  deleteItem,
  fromDynamoItem,
  fromDynamoItems,
  toIso,
} = require("./repository.util.js");

// No GSIs on this table: job applications are a small, full-list domain, so
// reads are a plain scan sorted in memory, and no derived attributes exist.
function byDateAppliedDesc(a, b) {
  const dateCompare = (b.dateApplied || "").localeCompare(a.dateApplied || "");
  if (dateCompare !== 0) return dateCompare;
  return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
}

// DynamoDB cannot marshall Date objects; store ISO strings instead. Stages
// are an embedded list of { id, title, link?, body? } — no derived keys.
function toDynamoItem(doc) {
  return {
    id: String(doc._id),
    company: doc.company,
    position: doc.position,
    dateApplied: doc.dateApplied,
    preferredRank: doc.preferredRank !== undefined ? doc.preferredRank : null,
    status: doc.status || "applied",
    link: doc.link,
    reference: doc.reference,
    notes: doc.notes,
    stages: Array.isArray(doc.stages) ? doc.stages : [],
    createdAt: toIso(doc.createdAt),
    updatedAt: toIso(doc.updatedAt),
  };
}

async function getAll() {
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.jobApplications,
  });
  return fromDynamoItems(items).sort(byDateAppliedDesc);
}

async function create(job) {
  const _id = newId();
  const doc = { _id, ...job };
  await docClient.send(
    new PutCommand({ TableName: TABLES.jobApplications, Item: toDynamoItem(doc) })
  );

  return doc;
}

async function update(id, updateFields) {
  // Merge into the current item and replace it whole, so partial
  // updates never touch embedded lists (stages) piecemeal.
  const { Item } = await docClient.send(
    new GetCommand({
      TableName: TABLES.jobApplications,
      Key: { id },
      ConsistentRead: true,
    })
  );
  if (!Item) return { acknowledged: true, modified: 0 };

  const updated = await sendIfConditionHolds(
    new PutCommand({
      TableName: TABLES.jobApplications,
      Item: toDynamoItem({ ...fromDynamoItem(Item), ...updateFields }),
      ConditionExpression: "attribute_exists(id)",
    })
  );
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

async function remove(id) {
  return deleteItem(TABLES.jobApplications, { id });
}

module.exports = {
  getAll,
  create,
  update,
  remove,
};
