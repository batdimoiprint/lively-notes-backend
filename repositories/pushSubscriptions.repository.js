const { ScanCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const { deleteItem, toIso } = require("./repository.util.js");

// Keyed by the subscription endpoint (natural key, no UUID).

async function save(subscription) {
  await docClient.send(
    new PutCommand({
      TableName: TABLES.pushSubscriptions,
      Item: { ...subscription, updatedAt: toIso(new Date()) },
    })
  );
  return { acknowledged: true };
}

async function remove(endpoint) {
  return deleteItem(TABLES.pushSubscriptions, { endpoint });
}

async function getAll() {
  return fetchAll(ScanCommand, { TableName: TABLES.pushSubscriptions });
}

module.exports = {
  save,
  remove,
  getAll,
};
