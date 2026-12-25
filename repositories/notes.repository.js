const {
  ScanCommand,
  QueryCommand,
  GetCommand,
  TransactWriteCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  buildSetExpression,
  sendIfConditionHolds,
  updateExisting,
  fromDynamoItems,
  toIso,
} = require("./repository.util.js");

// Notes missing "order" sort first.
function byOrderAsc(a, b) {
  return (a.order ?? -Infinity) - (b.order ?? -Infinity);
}

async function getAll() {
  const items = await fetchAll(ScanCommand, { TableName: TABLES.notes });
  return fromDynamoItems(items).sort(byOrderAsc);
}

async function getBySection(sectionId) {
  const items = await fetchAll(QueryCommand, {
    TableName: TABLES.notes,
    IndexName: "sectionId-order-index",
    KeyConditionExpression: "#sid = :sid",
    ExpressionAttributeNames: { "#sid": "sectionId" },
    ExpressionAttributeValues: { ":sid": sectionId },
  });
  return fromDynamoItems(items);
}

// Undefined when the note does not exist.
async function getSectionId(id) {
  const { Item } = await docClient.send(
    new GetCommand({ TableName: TABLES.notes, Key: { id }, ConsistentRead: true })
  );
  return Item && (Item.sectionId || "default");
}

function noteCountUpdate(sectionId, delta) {
  return {
    Update: {
      TableName: TABLES.sections,
      Key: { id: sectionId },
      UpdateExpression: "ADD noteCount :delta",
      ExpressionAttributeValues: { ":delta": delta },
    },
  };
}

async function search(query) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return [];

  const notes = await getAll();
  return notes.filter((note) =>
    [note.title, note.body].some((value) =>
      String(value || "").toLocaleLowerCase().includes(normalizedQuery)
    )
  );
}

async function create(payload) {
  const _id = newId();
  const note = {
    title: payload.title,
    body: payload.body,
    sectionId: payload.sectionId || "default",
    // New notes sort to the top, like notes missing an order.
    order: -1,
    createdAt: new Date(),
  };

  // The section's noteCount is a maintained counter, so note
  // create/delete/move must adjust it in the same transaction.
  await docClient.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: TABLES.notes,
            Item: { id: _id, ...note, createdAt: toIso(note.createdAt) },
          },
        },
        noteCountUpdate(note.sectionId, 1),
      ],
    })
  );

  return { _id, ...note };
}

async function update(id, fields) {
  if (fields.sectionId !== undefined) {
    const previousSectionId = await getSectionId(id);
    if (previousSectionId === undefined) {
      return { acknowledged: true, modified: 0 };
    }

    if (previousSectionId !== fields.sectionId) {
      // Condition on the note existing so the counters only shift when the
      // note item is actually updated.
      const { names, values, expression } = buildSetExpression(fields);
      const moved = await sendIfConditionHolds(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: TABLES.notes,
                Key: { id },
                UpdateExpression: expression,
                ConditionExpression: "attribute_exists(id)",
                ExpressionAttributeNames: names,
                ExpressionAttributeValues: values,
              },
            },
            noteCountUpdate(previousSectionId, -1),
            noteCountUpdate(fields.sectionId, 1),
          ],
        })
      );
      return { acknowledged: true, modified: moved ? 1 : 0 };
    }
  }

  const updated = await updateExisting(TABLES.notes, { id }, fields);
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

async function remove(id) {
  const sectionId = await getSectionId(id);
  if (sectionId === undefined) {
    return { acknowledged: true, deletedCount: 0 };
  }

  const removed = await sendIfConditionHolds(
    new TransactWriteCommand({
      TransactItems: [
        {
          Delete: {
            TableName: TABLES.notes,
            Key: { id },
            ConditionExpression: "attribute_exists(id)",
          },
        },
        noteCountUpdate(sectionId, -1),
      ],
    })
  );
  return { acknowledged: true, deletedCount: removed ? 1 : 0 };
}

async function updateOrder(orderedIds) {
  const results = await Promise.all(
    orderedIds.map((id, index) =>
      updateExisting(TABLES.notes, { id }, { order: index })
    )
  );
  return { acknowledged: true, modified: results.filter(Boolean).length };
}

module.exports = {
  getAll,
  getBySection,
  search,
  create,
  update,
  remove,
  updateOrder,
};
