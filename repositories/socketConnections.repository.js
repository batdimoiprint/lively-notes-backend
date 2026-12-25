const { DeleteCommand, PutCommand, ScanCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");

// API Gateway closes every socket after two hours. DynamoDB removes the rows
// of sockets that never reported a disconnect some time after that.
const LIFETIME_MS = 2 * 60 * 60 * 1000;

async function add(id) {
  const connectedAt = Date.now();
  const expiresAt = Math.floor((connectedAt + LIFETIME_MS) / 1000);
  await docClient.send(
    new PutCommand({ TableName: TABLES.socketConnections, Item: { id, connectedAt, expiresAt } })
  );
}

async function remove(id) {
  await docClient.send(new DeleteCommand({ TableName: TABLES.socketConnections, Key: { id } }));
}

async function getAll() {
  return fetchAll(ScanCommand, { TableName: TABLES.socketConnections, ConsistentRead: true });
}

module.exports = { add, remove, getAll };
