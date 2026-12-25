const { ScanCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  updateExisting,
  deleteItem,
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
    ConsistentRead: true,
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
  // Sets only the given fields, so quick edits to different cells of one row
  // cannot undo each other. Stages are replaced as a whole.
  const updated = await updateExisting(TABLES.jobApplications, { id }, updateFields);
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
