const crypto = require("crypto");
const { UpdateCommand, DeleteCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient } = require("../db/dynamo.js");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Records created in the MongoDB era keep their ObjectId hex string as id.
const LEGACY_ID_REGEX = /^[0-9a-f]{24}$/i;

function newId() {
  return crypto.randomUUID();
}

function isValidId(id) {
  return (
    typeof id === "string" && (LEGACY_ID_REGEX.test(id) || UUID_REGEX.test(id))
  );
}

function buildSetExpression(fields) {
  const names = {};
  const values = {};
  const sets = [];
  Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .forEach(([key, value], i) => {
      names[`#f${i}`] = key;
      values[`:v${i}`] = value;
      sets.push(`#f${i} = :v${i}`);
    });
  return { names, values, expression: `SET ${sets.join(", ")}`, isEmpty: sets.length === 0 };
}

// Resolves to false when the write's condition fails (the item is missing);
// every other error propagates so the request fails instead of losing data.
async function sendIfConditionHolds(command) {
  try {
    await docClient.send(command);
    return true;
  } catch (err) {
    const conditionFailed =
      err.name === "ConditionalCheckFailedException" ||
      (err.name === "TransactionCanceledException" &&
        err.CancellationReasons?.some((r) => r.Code === "ConditionalCheckFailed"));
    if (conditionFailed) return false;
    throw err;
  }
}

// SETs fields on an existing item; never creates one.
async function updateExisting(TableName, Key, fields) {
  const { names, values, expression, isEmpty } = buildSetExpression(fields);
  if (isEmpty) return false;
  return sendIfConditionHolds(
    new UpdateCommand({
      TableName,
      Key,
      UpdateExpression: expression,
      ConditionExpression: "attribute_exists(#pk)",
      ExpressionAttributeNames: { ...names, "#pk": Object.keys(Key)[0] },
      ExpressionAttributeValues: values,
    })
  );
}

async function deleteItem(TableName, Key) {
  const { Attributes } = await docClient.send(
    new DeleteCommand({ TableName, Key, ReturnValues: "ALL_OLD" })
  );
  return { acknowledged: true, deletedCount: Attributes ? 1 : 0 };
}

// DynamoDB items store the id under "id"; the API contract (and the frontend)
// expect documents keyed by "_id".
function fromDynamoItem(item) {
  if (!item) return null;
  const { id, ...rest } = item;
  return id !== undefined ? { _id: id, ...rest } : rest;
}

function fromDynamoItems(items) {
  return (items || []).map(fromDynamoItem);
}

// DynamoDB cannot marshall Date objects; store ISO strings instead.
function toIso(value) {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function chunk(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

module.exports = {
  newId,
  isValidId,
  buildSetExpression,
  sendIfConditionHolds,
  updateExisting,
  deleteItem,
  fromDynamoItem,
  fromDynamoItems,
  toIso,
  chunk,
};
