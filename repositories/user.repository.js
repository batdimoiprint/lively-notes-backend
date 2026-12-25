const { ScanCommand, GetCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const { newId, updateExisting, fromDynamoItem } = require("./repository.util.js");

async function getFirstUser() {
  // Single-tenant login pattern: load the one user row.
  const { Items } = await docClient.send(
    new ScanCommand({ TableName: TABLES.user, Limit: 1 })
  );
  return fromDynamoItem(Items?.[0]);
}

async function getAllUsers() {
  const items = await fetchAll(ScanCommand, { TableName: TABLES.user });
  return items.map(fromDynamoItem);
}

async function getById(userId) {
  const { Item } = await docClient.send(
    new GetCommand({ TableName: TABLES.user, Key: { id: String(userId) } })
  );
  return fromDynamoItem(Item);
}

async function create({ code }) {
  const _id = newId();
  await docClient.send(
    new PutCommand({
      TableName: TABLES.user,
      Item: { id: _id, code, igUsernames: [] },
    })
  );
  return { _id, code, igUsernames: [] };
}

async function updateIgUsernames(userId, igUsernames) {
  const updated = await updateExisting(
    TABLES.user,
    { id: String(userId) },
    { igUsernames }
  );
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

// pomodoroSound holds metadata only ({ publicId, url, mimeType, fileName,
// size, updatedAt }); the audio itself lives in Cloudinary because uploads can
// exceed DynamoDB's 400KB item limit.

async function getPomodoroSound(userId) {
  const user = await getById(userId);
  if (!user) {
    return { notFound: true, sound: null };
  }
  return { notFound: false, sound: user.pomodoroSound || null };
}

async function setPomodoroSound(userId, sound) {
  const updated = await updateExisting(
    TABLES.user,
    { id: String(userId) },
    { pomodoroSound: sound }
  );
  return { notFound: !updated };
}

module.exports = {
  getFirstUser,
  getAllUsers,
  getById,
  create,
  updateIgUsernames,
  getPomodoroSound,
  setPomodoroSound,
};
