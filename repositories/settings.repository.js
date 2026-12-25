const { GetCommand, PutCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES } = require("../db/dynamo.js");
const { buildSetExpression, fromDynamoItem } = require("./repository.util.js");

// Settings is a single global document under a fixed key.
const SETTINGS_ID = "SETTINGS";

function stripIds(payload) {
  const { _id, id, ...rest } = payload;
  return rest;
}

async function getSettings() {
  const { Item } = await docClient.send(
    new GetCommand({
      TableName: TABLES.settings,
      Key: { id: SETTINGS_ID },
      ConsistentRead: true,
    })
  );
  // The API contract is an array.
  return Item ? [fromDynamoItem(Item)] : [];
}

async function resetSettings(payload) {
  const settings = stripIds(payload);
  await docClient.send(
    new PutCommand({
      TableName: TABLES.settings,
      Item: { id: SETTINGS_ID, ...settings },
    })
  );
  return { _id: SETTINGS_ID, ...settings };
}

async function patchSettings(payload) {
  const { names, values, expression, isEmpty } = buildSetExpression(stripIds(payload));
  if (isEmpty) return { acknowledged: true, modified: 0 };

  await docClient.send(
    new UpdateCommand({
      TableName: TABLES.settings,
      Key: { id: SETTINGS_ID },
      UpdateExpression: expression,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    })
  );
  return { acknowledged: true, modified: 1 };
}

module.exports = {
  getSettings,
  resetSettings,
  patchSettings,
};
