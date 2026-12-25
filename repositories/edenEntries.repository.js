const { ScanCommand, GetCommand, PutCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  sendIfConditionHolds,
  deleteItem,
  fromDynamoItem,
  fromDynamoItems,
} = require("./repository.util.js");

const TableName = TABLES.edenEntries;

function byNewest(a, b) {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
}

async function getAll() {
  const items = await fetchAll(ScanCommand, { TableName, ConsistentRead: true });
  return fromDynamoItems(items).sort(byNewest);
}

// Resolves to { entry, created }. Sending the same _id again returns the
// stored entry, so a client that lost the first answer can safely retry.
async function create({ _id = newId(), ...fields }) {
  const now = new Date().toISOString();
  const Item = { id: _id, ...fields, createdAt: now, updatedAt: now };
  const created = await sendIfConditionHolds(
    new PutCommand({ TableName, Item, ConditionExpression: "attribute_not_exists(id)" })
  );
  if (created) return { entry: fromDynamoItem(Item), created };
  const stored = await docClient.send(
    new GetCommand({ TableName, Key: { id: _id }, ConsistentRead: true })
  );
  return { entry: fromDynamoItem(stored.Item), created };
}

async function update(id, fields) {
  const sets = Object.entries({ ...fields, updatedAt: new Date().toISOString() });
  const updated = await sendIfConditionHolds(
    new UpdateCommand({
      TableName,
      Key: { id },
      // The text an entry was imported from no longer matches after an edit.
      UpdateExpression: `SET ${sets.map((_, i) => `#f${i} = :v${i}`).join(", ")} REMOVE rawContent`,
      ConditionExpression: "attribute_exists(id)",
      ExpressionAttributeNames: Object.fromEntries(sets.map(([name], i) => [`#f${i}`, name])),
      ExpressionAttributeValues: Object.fromEntries(sets.map(([, value], i) => [`:v${i}`, value])),
    })
  );
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

async function remove(id) {
  return deleteItem(TableName, { id });
}

// Stores entries written elsewhere with their own times. A stored entry is
// replaced only by a newer one. Resolves to the number that was stored.
async function importAll(entries) {
  const stored = await Promise.all(
    entries.map(({ _id, ...fields }) =>
      sendIfConditionHolds(
        new PutCommand({
          TableName,
          Item: { id: _id, ...fields },
          ConditionExpression: "attribute_not_exists(id) OR updatedAt < :updatedAt",
          ExpressionAttributeValues: { ":updatedAt": fields.updatedAt },
        })
      )
    )
  );
  return stored.filter(Boolean).length;
}

module.exports = { getAll, create, update, remove, importAll };
