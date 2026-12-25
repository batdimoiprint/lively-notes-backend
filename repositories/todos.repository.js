const { ScanCommand, GetCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  sendIfConditionHolds,
  updateExisting,
  deleteItem,
  fromDynamoItem,
  fromDynamoItems,
} = require("./repository.util.js");

async function getAll() {
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.todos,
    ConsistentRead: true,
  });
  // createdAt is an ISO string, so string compare sorts correctly.
  return fromDynamoItems(items).sort((a, b) =>
    (b.createdAt || "").localeCompare(a.createdAt || "")
  );
}

// Resolves to { todo, created }. Sending the same _id again returns the stored
// todo, so a client that lost the first answer can safely retry.
async function create({ _id = newId(), text }) {
  const todo = { text, completed: false, createdAt: new Date().toISOString() };
  const created = await sendIfConditionHolds(
    new PutCommand({
      TableName: TABLES.todos,
      Item: { id: _id, ...todo },
      ConditionExpression: "attribute_not_exists(id)",
    })
  );
  if (created) return { todo: { _id, ...todo }, created };

  const { Item } = await docClient.send(
    new GetCommand({ TableName: TABLES.todos, Key: { id: _id }, ConsistentRead: true })
  );
  return { todo: fromDynamoItem(Item), created };
}

async function remove(id) {
  return deleteItem(TABLES.todos, { id });
}

async function update(id, fields) {
  const updated = await updateExisting(TABLES.todos, { id }, fields);
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

module.exports = {
  getAll,
  create,
  remove,
  update,
};
