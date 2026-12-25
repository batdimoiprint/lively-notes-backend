const {
  ScanCommand,
  GetCommand,
  UpdateCommand,
  TransactWriteCommand,
} = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES, fetchAll } = require("../db/dynamo.js");
const {
  newId,
  updateExisting,
  isConditionFailure,
  fromDynamoItem,
  fromDynamoItems,
} = require("./repository.util.js");

// Notes missing "order" sort first. New notes share one order, newest on top.
function byOrderAsc(a, b) {
  const byOrder = (a.order ?? -1) - (b.order ?? -1);
  return byOrder || (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
}

async function getAll() {
  // Clients refetch as soon as they hear about a change, so read consistently.
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.notes,
    ConsistentRead: true,
  });
  return fromDynamoItems(items).sort(byOrderAsc);
}

async function getById(id) {
  const { Item } = await docClient.send(
    new GetCommand({ TableName: TABLES.notes, Key: { id }, ConsistentRead: true })
  );
  return fromDynamoItem(Item);
}

// A consistent scan rather than the section index: the index lags behind
// writes, and deleting a section must not miss a note that just arrived.
async function getIdsInSection(sectionId) {
  const items = await fetchAll(ScanCommand, {
    TableName: TABLES.notes,
    ConsistentRead: true,
    ProjectionExpression: "id",
    FilterExpression: "sectionId = :sid",
    ExpressionAttributeValues: { ":sid": sectionId },
  });
  return items.map((item) => item.id);
}

// The section must exist: ADD on a missing key would create an untitled one.
function noteCountUpdate(sectionId, delta) {
  return {
    Update: {
      TableName: TABLES.sections,
      Key: { id: sectionId },
      UpdateExpression: "ADD noteCount :delta",
      ConditionExpression: "attribute_exists(id)",
      ExpressionAttributeValues: { ":delta": delta },
    },
  };
}

const MAX_ATTEMPTS = 5;

// Resolves to the indexes of the items whose condition failed; none means the
// transaction was written.
async function transact(TransactItems, attempt = 1) {
  try {
    await docClient.send(new TransactWriteCommand({ TransactItems }));
    return [];
  } catch (err) {
    const codes = (err.CancellationReasons || []).map((reason) => reason.Code);
    // Another write holds one of the items, usually the section counter.
    if (codes.includes("TransactionConflict") && attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt));
      return transact(TransactItems, attempt + 1);
    }
    if (!codes.includes("ConditionalCheckFailed")) throw err;
    return codes.flatMap((code, i) => (code === "ConditionalCheckFailed" ? [i] : []));
  }
}

// The section's noteCount is a maintained counter, so a note write that adds,
// removes, or moves a note adjusts it in the same transaction. The section a
// note enters must exist; the one it leaves may already be gone.
// Resolves to "done", "note-changed" (the note's own condition failed), or
// "section-missing".
async function writeWithCounts(noteWrite, { from, to }) {
  const items = [noteWrite];
  if (to) items.push(noteCountUpdate(to, 1));
  if (from) items.push(noteCountUpdate(from, -1));

  const failed = await transact(items);
  if (failed.length === 0) return "done";
  if (failed.includes(0)) return "note-changed";
  if (to && failed.includes(1)) return "section-missing";
  return writeWithCounts(noteWrite, { to });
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

// Resolves to { note, created }, or to null when the section does not exist.
// Sending the same _id again returns the stored note, so a client that lost
// the first answer can safely retry.
async function create({ _id = newId(), title, body, sectionId = "default" }) {
  const note = {
    title,
    body,
    sectionId,
    // New notes sort to the top, like notes missing an order.
    order: -1,
    createdAt: new Date().toISOString(),
    revision: 0,
  };
  const result = await writeWithCounts(
    {
      Put: {
        TableName: TABLES.notes,
        Item: { id: _id, ...note },
        ConditionExpression: "attribute_not_exists(id)",
      },
    },
    { to: sectionId }
  );
  if (result === "section-missing") return null;
  if (result === "note-changed") return { note: await getById(_id), created: false };
  return { note: { _id, ...note }, created: true };
}

// Saves title and body and resolves to the new revision. Resolves to null when
// the note is missing or, if baseRevision is given, no longer at that revision.
async function updateContent(id, { title, body }, baseRevision) {
  const values = { ":zero": 0, ":one": 1 };
  const sets = ["revision = if_not_exists(revision, :zero) + :one"];
  if (title !== undefined) {
    sets.push("title = :title");
    values[":title"] = title;
  }
  if (body !== undefined) {
    sets.push("body = :body");
    values[":body"] = body;
  }

  let condition = "attribute_exists(id)";
  if (baseRevision !== undefined) {
    values[":base"] = baseRevision;
    // Notes written before revisions existed count as revision 0.
    condition +=
      baseRevision === 0
        ? " AND (attribute_not_exists(revision) OR revision = :base)"
        : " AND revision = :base";
  }

  try {
    const { Attributes } = await docClient.send(
      new UpdateCommand({
        TableName: TABLES.notes,
        Key: { id },
        UpdateExpression: `SET ${sets.join(", ")}`,
        ConditionExpression: condition,
        ExpressionAttributeValues: values,
        ReturnValues: "UPDATED_NEW",
      })
    );
    return Attributes.revision;
  } catch (err) {
    if (isConditionFailure(err)) return null;
    throw err;
  }
}

// Holds only while the note is still in the section it was read from, so two
// moves or deletes at once cannot both adjust that section's counter.
function whileInSection(note) {
  return note.sectionId === undefined
    ? { ConditionExpression: "attribute_exists(id) AND attribute_not_exists(sectionId)" }
    : {
        ConditionExpression: "sectionId = :from",
        ExpressionAttributeValues: { ":from": note.sectionId },
      };
}

// Resolves to "done", "note-missing", or "section-missing".
async function moveToSection(id, sectionId) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const note = await getById(id);
    if (!note) return "note-missing";
    const from = note.sectionId || "default";
    if (from === sectionId) return "done";

    const { ConditionExpression, ExpressionAttributeValues } = whileInSection(note);
    const result = await writeWithCounts(
      {
        Update: {
          TableName: TABLES.notes,
          Key: { id },
          UpdateExpression: "SET sectionId = :to",
          ConditionExpression,
          ExpressionAttributeValues: { ...ExpressionAttributeValues, ":to": sectionId },
        },
      },
      { from, to: sectionId }
    );
    if (result !== "note-changed") return result;
  }
  throw new Error(`Note ${id} kept changing while it was being moved`);
}

async function remove(id) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const note = await getById(id);
    if (!note) return { acknowledged: true, deletedCount: 0 };

    const result = await writeWithCounts(
      { Delete: { TableName: TABLES.notes, Key: { id }, ...whileInSection(note) } },
      { from: note.sectionId || "default" }
    );
    if (result === "done") return { acknowledged: true, deletedCount: 1 };
  }
  throw new Error(`Note ${id} kept changing while it was being deleted`);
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
  getById,
  getIdsInSection,
  search,
  create,
  updateContent,
  moveToSection,
  remove,
  updateOrder,
};
