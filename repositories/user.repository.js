const {
  ScanCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  sendIfConditionHolds,
  updateExisting,
  fromDynamoItem,
} = require("./repository.util.js");

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_SECONDS = 15 * 60;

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

// Counts a login attempt before the code is checked, so parallel guesses cannot
// get past the limit. Resolves to 0 when the attempt may go ahead, otherwise to
// the seconds until the next one may.
async function claimLoginAttempt(userId) {
  const now = Math.floor(Date.now() / 1000);
  const claim = (UpdateExpression, ConditionExpression, values) =>
    sendIfConditionHolds(
      new UpdateCommand({
        TableName: TABLES.user,
        Key: { id: String(userId) },
        UpdateExpression,
        ConditionExpression,
        ExpressionAttributeValues: { ":one": 1, ":now": now, ...values },
      })
    );

  const allowed =
    (await claim(
      "SET loginAttempts = loginAttempts + :one",
      "loginWindowEnd > :now AND loginAttempts < :max",
      { ":max": MAX_LOGIN_ATTEMPTS }
    )) ||
    (await claim(
      "SET loginAttempts = :one, loginWindowEnd = :end",
      "attribute_exists(id) AND (attribute_not_exists(loginWindowEnd) OR loginWindowEnd <= :now)",
      { ":end": now + LOGIN_WINDOW_SECONDS }
    ));
  if (allowed) return 0;

  const user = await getById(userId);
  return Math.max(1, (user?.loginWindowEnd ?? 0) - now);
}

async function clearLoginAttempts(userId) {
  await docClient.send(
    new UpdateCommand({
      TableName: TABLES.user,
      Key: { id: String(userId) },
      UpdateExpression: "REMOVE loginAttempts, loginWindowEnd",
    })
  );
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
  claimLoginAttempt,
  clearLoginAttempts,
  getPomodoroSound,
  setPomodoroSound,
};
