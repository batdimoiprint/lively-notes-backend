const { ScanCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  sendIfConditionHolds,
  updateExisting,
  deleteItem,
  fromDynamoItems,
} = require("./repository.util.js");

function byOrderAsc(a, b) {
  return (a.order ?? -Infinity) - (b.order ?? -Infinity);
}

async function getAll() {
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.sections,
    ConsistentRead: true,
  });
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

// Resolves to null when a section with this id already exists.
async function create({ _id, title, order }) {
  const section = { title, order, createdAt: new Date().toISOString(), noteCount: 0 };
  const created = await sendIfConditionHolds(
    new PutCommand({
      TableName: TABLES.sections,
      Item: { id: _id, ...section },
      ConditionExpression: "attribute_not_exists(id)",
    })
  );
  return created ? { _id, ...section } : null;
}

async function remove(id) {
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
        createdAt: new Date().toISOString(),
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
