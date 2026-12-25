const edenEntriesService = require("../service/edenEntries.service.js");
const { isValidId } = require("../repositories/repository.util.js");
const { isValidDateString } = require("../shared/dates.js");
const { HttpError } = require("../shared/http-error.js");

const TEXT_FIELDS = ["title", "whatIdidLastWorkday", "whatIWillDoToday", "blockers", "notes"];
const MAX_IMPORT = 100;

// Entries from before the API carry ids such as "eden-task-2026-10-01".
function isEntryId(id) {
  return isValidId(id) || (typeof id === "string" && /^eden-task-[\w-]{1,64}$/.test(id));
}

function readId({ _id }) {
  if (!isEntryId(_id)) throw new HttpError(400, "Valid _id is required");
  return _id;
}

// Returns the given fields, trimmed. Rejects wrong types and an empty title.
function readFields(body) {
  const fields = {};
  for (const name of TEXT_FIELDS) {
    if (body[name] === undefined) continue;
    if (typeof body[name] !== "string") throw new HttpError(400, `${name} must be text`);
    fields[name] = body[name].trim();
  }
  if (fields.title === "") throw new HttpError(400, "Title is required");
  if (body.date !== undefined) {
    if (!isValidDateString(body.date)) throw new HttpError(400, "Valid date (YYYY-MM-DD) is required");
    fields.date = body.date;
  }
  return fields;
}

function readNewEntry(body) {
  const fields = readFields(body);
  if (!fields.title) throw new HttpError(400, "Title is required");
  if (!fields.date) throw new HttpError(400, "Valid date (YYYY-MM-DD) is required");
  return { whatIdidLastWorkday: "", whatIWillDoToday: "", blockers: "", notes: "", ...fields };
}

function readImportedEntry(entry) {
  if (!entry || typeof entry !== "object") throw new HttpError(400, "Each entry must be an object");
  const { rawContent, createdAt, updatedAt } = entry;
  if (![createdAt, updatedAt].every((time) => Date.parse(time))) {
    throw new HttpError(400, "createdAt and updatedAt are required");
  }
  return {
    _id: readId(entry),
    ...readNewEntry(entry),
    ...(typeof rawContent === "string" && rawContent && { rawContent }),
    createdAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString(),
  };
}

// Express 5 passes rejected promises to the error handler.
async function listEntries(req, res) {
  res.json(await edenEntriesService.getAll());
}

async function createEntry(req, res) {
  const _id = req.body._id === undefined ? undefined : readId(req.body);
  res.status(201).json(await edenEntriesService.createEntry({ _id, ...readNewEntry(req.body) }));
}

async function updateEntry(req, res) {
  const id = readId(req.body);
  const fields = readFields(req.body);
  if (Object.keys(fields).length === 0) throw new HttpError(400, "Nothing to update");
  res.json(await edenEntriesService.updateEntry(id, fields));
}

async function deleteEntry(req, res) {
  res.json(await edenEntriesService.deleteEntry(readId(req.body)));
}

async function importEntries(req, res) {
  const { entries } = req.body;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_IMPORT) {
    throw new HttpError(400, `Send 1 to ${MAX_IMPORT} entries`);
  }
  res.json(await edenEntriesService.importEntries(entries.map(readImportedEntry)));
}

module.exports = {
  listEntries,
  createEntry,
  updateEntry,
  deleteEntry,
  importEntries,
  readImportedEntry,
};
