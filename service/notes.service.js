const notesRepository = require("../repositories/notes.repository.js");
const { isValidId } = require("../repositories/repository.util.js");
const { broadcastSyncEvent } = require("./sync.service.js");
const sectionsRepository = require("../repositories/sections.repository.js");
const { HttpError } = require("../shared/http-error.js");

// Creating, moving, and deleting notes also changes section note counts, so
// clients refresh sections on every "notes" event too.

async function getAll() {
  return notesRepository.getAll();
}

async function searchNotes(query) {
  const [notes, sections] = await Promise.all([
    notesRepository.search(query),
    sectionsRepository.getAll(),
  ]);
  const sectionTitles = new Map(sections.map((section) => [section._id, section.title]));
  return notes.map((note) => ({
    ...note,
    sectionTitle: sectionTitles.get(note.sectionId || "default") || "Notes",
  }));
}

async function createNote(payload) {
  let result = await notesRepository.create(payload);
  if (!result) {
    // The section was deleted, perhaps while this note waited to be sent. Keep
    // the note rather than refuse it.
    await sectionsRepository.initializeDefaultSection();
    result = await notesRepository.create({ ...payload, sectionId: "default" });
  }
  if (result.created) {
    await broadcastSyncEvent({ domain: "notes", action: "create", id: result.note._id });
  }
  return result.note;
}

async function deleteNote(id) {
  const result = await notesRepository.remove(id);
  if (result.deletedCount > 0) {
    await broadcastSyncEvent({ domain: "notes", action: "delete", id });
  }
  return result;
}

async function move(id, sectionId) {
  const result = await notesRepository.moveToSection(id, sectionId);
  if (result === "note-missing") throw new HttpError(404, "Note not found");
  if (result === "section-missing") throw new HttpError(404, "Section not found");
}

// baseRevision is the revision the edit started from. When someone else saved
// since then, the edit is refused and the stored note is returned with the 409.
async function updateNote({ _id, title, body, sectionId, baseRevision }) {
  let revision;
  if (title !== undefined || body !== undefined) {
    revision = await notesRepository.updateContent(_id, { title, body }, baseRevision);
    if (revision === null) {
      const note = await notesRepository.getById(_id);
      if (!note) throw new HttpError(404, "Note not found");
      throw new HttpError(409, "This note changed on another device", { note });
    }
  }
  if (sectionId !== undefined) await move(_id, sectionId);

  await broadcastSyncEvent({ domain: "notes", action: "update", id: _id });
  return { acknowledged: true, modified: 1, revision };
}

async function updateOrder(orderedIds) {
  const result = await notesRepository.updateOrder(orderedIds);
  await broadcastSyncEvent({ domain: "notes", action: "reorder" });
  return result;
}

async function moveToSection(noteId, sectionId) {
  await move(noteId, sectionId);
  await broadcastSyncEvent({ domain: "notes", action: "update", id: noteId });
  return { acknowledged: true, modified: 1 };
}

module.exports = {
  getAll,
  searchNotes,
  createNote,
  deleteNote,
  updateNote,
  updateOrder,
  moveToSection,
  isValidId,
};
