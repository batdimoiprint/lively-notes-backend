const { GetCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES } = require("../db/dynamo.js");

// Single item in the settings table, next to (and never read by) "SETTINGS".
// Lambda roles that serve synced domains need GetItem/PutItem on that table.
const SYNC_STATE_ID = "SYNC_STATE";

async function save({ lastEventTimestamp, lastEvent }) {
  await docClient.send(
    new PutCommand({
      TableName: TABLES.settings,
      Item: { id: SYNC_STATE_ID, lastEventTimestamp, lastEvent },
    })
  );
}

async function get() {
  const { Item } = await docClient.send(
    new GetCommand({
      TableName: TABLES.settings,
      Key: { id: SYNC_STATE_ID },
      ConsistentRead: true,
    })
  );
  return Item || null;
}

module.exports = { save, get };
