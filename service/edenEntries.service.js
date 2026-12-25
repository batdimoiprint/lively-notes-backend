const edenEntriesRepository = require("../repositories/edenEntries.repository.js");
const { broadcastSyncEvent } = require("./sync.service.js");
const { HttpError } = require("../shared/http-error.js");

const announce = (action, id) => broadcastSyncEvent({ domain: "edenEntries", action, id });

async function getAll() {
  return edenEntriesRepository.getAll();
}

async function createEntry(fields) {
  const { entry, created } = await edenEntriesRepository.create(fields);
  if (created) await announce("create", entry._id);
  return entry;
}

async function updateEntry(id, fields) {
  const result = await edenEntriesRepository.update(id, fields);
  if (result.modified === 0) throw new HttpError(404, "Entry not found");
  await announce("update", id);
  return result;
}

async function deleteEntry(id) {
  const result = await edenEntriesRepository.remove(id);
  if (result.deletedCount === 0) throw new HttpError(404, "Entry not found");
  await announce("delete", id);
  return result;
}

async function importEntries(entries) {
  const importedCount = await edenEntriesRepository.importAll(entries);
  if (importedCount > 0) await announce("import");
  return { importedCount };
}

module.exports = { getAll, createEntry, updateEntry, deleteEntry, importEntries };
