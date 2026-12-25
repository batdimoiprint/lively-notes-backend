const {
  ScanCommand,
  QueryCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  sendIfConditionHolds,
  deleteItem,
  fromDynamoItem,
  fromDynamoItems,
  toIso,
} = require("./repository.util.js");

// The derived GSI attributes are storage plumbing, not part of the API
// contract.
function stripDerived(items) {
  return items.map(
    ({ monthKey, dateCreatedAt, pendingPk, pendingReminderAt, ...rest }) => rest
  );
}

function byDateCreatedAtAsc(a, b) {
  const dateCompare = (a.date || "").localeCompare(b.date || "");
  if (dateCompare !== 0) return dateCompare;
  return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
}

// Derived DynamoDB attributes:
// - monthKey/dateCreatedAt serve the month-date-index GSI (getByMonth).
// - pendingPk/pendingReminderAt are sparse: present only while a reminder is
//   unsent, so the pending-reminders-index GSI holds exactly the due-check
//   working set and getDueReminders never scans.
function toDynamoItem(doc) {
  const createdAtIso = toIso(doc.createdAt);
  const item = {
    id: String(doc._id),
    title: doc.title,
    body: doc.body,
    date: doc.date,
    reminderAt: toIso(doc.reminderAt),
    reminderInterval: doc.reminderInterval || "once",
    reminderSent: !!doc.reminderSent,
    isWholeDay: !!doc.isWholeDay,
    createdAt: createdAtIso,
    monthKey: String(doc.date).slice(0, 7),
    dateCreatedAt: `${doc.date}#${createdAtIso}`,
  };
  if (doc.reminderAt && !doc.reminderSent) {
    item.pendingPk = "PENDING";
    item.pendingReminderAt = toIso(doc.reminderAt);
  }
  return item;
}

async function getAll() {
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.calendarNotes,
    ConsistentRead: true,
  });
  return stripDerived(fromDynamoItems(items)).sort(byDateCreatedAtAsc);
}

async function getByMonth(year, month) {
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const items = await fetchAll(QueryCommand, {
    TableName: TABLES.calendarNotes,
    IndexName: "month-date-index",
    KeyConditionExpression: "#mk = :mk",
    ExpressionAttributeNames: { "#mk": "monthKey" },
    ExpressionAttributeValues: { ":mk": monthKey },
  });
  return stripDerived(fromDynamoItems(items));
}

async function create(note) {
  const _id = newId();
  const doc = { _id, ...note };
  await docClient.send(
    new PutCommand({ TableName: TABLES.calendarNotes, Item: toDynamoItem(doc) })
  );

  return doc;
}

async function update(id, updateFields) {
  // Merge into the current item and replace it whole, so the
  // derived attributes (monthKey, dateCreatedAt, pending pair) stay correct.
  const { Item } = await docClient.send(
    new GetCommand({
      TableName: TABLES.calendarNotes,
      Key: { id },
      ConsistentRead: true,
    })
  );
  if (!Item) return { acknowledged: true, modified: 0 };

  const updated = await sendIfConditionHolds(
    new PutCommand({
      TableName: TABLES.calendarNotes,
      Item: toDynamoItem({ ...fromDynamoItem(Item), ...updateFields }),
      ConditionExpression: "attribute_exists(id)",
    })
  );
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

async function remove(id) {
  return deleteItem(TABLES.calendarNotes, { id });
}

async function getDueReminders() {
  const items = await fetchAll(QueryCommand, {
    TableName: TABLES.calendarNotes,
    IndexName: "pending-reminders-index",
    KeyConditionExpression: "#pk = :pk AND #due <= :now",
    ExpressionAttributeNames: {
      "#pk": "pendingPk",
      "#due": "pendingReminderAt",
    },
    ExpressionAttributeValues: { ":pk": "PENDING", ":now": toIso(new Date()) },
  });
  return stripDerived(fromDynamoItems(items));
}

async function markReminderSent(id) {
  const updated = await sendIfConditionHolds(
    new UpdateCommand({
      TableName: TABLES.calendarNotes,
      Key: { id: String(id) },
      UpdateExpression:
        "SET reminderSent = :sent REMOVE pendingPk, pendingReminderAt",
      ConditionExpression: "attribute_exists(id)",
      ExpressionAttributeValues: { ":sent": true },
    })
  );
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

module.exports = {
  getAll,
  getByMonth,
  create,
  update,
  remove,
  getDueReminders,
  markReminderSent,
};
