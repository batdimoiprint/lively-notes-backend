const {
  ScanCommand,
  PutCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  updateExisting,
  deleteItem,
  fromDynamoItems,
  toIso,
} = require("./repository.util.js");

async function getAll() {
  const items = await fetchAll(ScanCommand, { TableName: TABLES.todos });
  // createdAt is an ISO string, so string compare sorts correctly.
  return fromDynamoItems(items).sort((a, b) =>
    (b.createdAt || "").localeCompare(a.createdAt || "")
  );
}

async function create(payload) {
  const _id = newId();
  const todo = {
    text: payload.text,
    completed: false,
    createdAt: new Date(),
  };
  await docClient.send(
    new PutCommand({
      TableName: TABLES.todos,
      Item: { id: _id, ...todo, createdAt: toIso(todo.createdAt) },
    })
  );

  return { _id, ...todo };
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
