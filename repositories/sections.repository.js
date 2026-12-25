const {
  ScanCommand,
  QueryCommand,
  PutCommand,
  UpdateCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  sendIfConditionHolds,
  updateExisting,
  deleteItem,
  fromDynamoItems,
  toIso,
} = require("./repository.util.js");

function byOrderAsc(a, b) {
  return (a.order ?? -Infinity) - (b.order ?? -Infinity);
}

async function getAll() {
  const items = await fetchAll(ScanCommand, { TableName: TABLES.sections });
  return fromDynamoItems(items).sort(byOrderAsc);
}

async function getAllWithNoteCounts() {
  // noteCount is a maintained counter attribute (kept in sync by the notes
  // repository), so no join is needed.
  const sections = await getAll();
  return sections.map((section) => ({
    ...section,
    noteCount: section.noteCount ?? 0,
  }));
}

async function create(payload) {
  const section = {
    _id: payload._id || payload.title.toLowerCase().replace(/\s+/g, "-"),
    title: payload.title,
    order: payload.order || 0,
    createdAt: new Date(),
  };
  const { _id, ...fields } = section;
  // Fail on a duplicate id instead of overwriting the existing section.
  await docClient.send(
    new PutCommand({
      TableName: TABLES.sections,
      Item: {
        id: _id,
        ...fields,
        createdAt: toIso(section.createdAt),
        noteCount: 0,
      },
      ConditionExpression: "attribute_not_exists(id)",
    })
  );

  return section;
}

async function remove(id) {
  // Orphaned notes cascade to the default section.
  const notes = await fetchAll(QueryCommand, {
    TableName: TABLES.notes,
    IndexName: "sectionId-order-index",
    KeyConditionExpression: "#sid = :sid",
    ExpressionAttributeNames: { "#sid": "sectionId" },
    ExpressionAttributeValues: { ":sid": id },
  });

  const moved = await Promise.all(
    notes.map((note) =>
      updateExisting(TABLES.notes, { id: note.id }, { sectionId: "default" })
    )
  );
  const movedCount = moved.filter(Boolean).length;

  if (movedCount > 0) {
    await docClient.send(
      new UpdateCommand({
        TableName: TABLES.sections,
        Key: { id: "default" },
        UpdateExpression: "ADD noteCount :moved",
        ExpressionAttributeValues: { ":moved": movedCount },
      })
    );
  }

  return deleteItem(TABLES.sections, { id });
}

async function update({ _id, title, order }) {
  const updated = await updateExisting(
    TABLES.sections,
    { id: _id },
    { title, order }
  );
  return { acknowledged: true, modified: updated ? 1 : 0 };
}

async function updateOrder(orderedIds) {
  const results = await Promise.all(
    orderedIds.map((id, index) =>
      updateExisting(TABLES.sections, { id }, { order: index })
    )
  );
  return { acknowledged: true, modified: results.filter(Boolean).length };
}

async function initializeDefaultSection() {
  // No-op when the default section already exists.
  await sendIfConditionHolds(
    new PutCommand({
      TableName: TABLES.sections,
      Item: {
        id: "default",
        title: "Notes",
        order: 0,
        createdAt: toIso(new Date()),
        noteCount: 0,
      },
      ConditionExpression: "attribute_not_exists(id)",
    })
  );
}

module.exports = {
  getAll,
  getAllWithNoteCounts,
  create,
  remove,
  update,
  updateOrder,
  initializeDefaultSection,
};
