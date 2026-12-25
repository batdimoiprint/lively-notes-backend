const sectionsRepository = require("../repositories/sections.repository.js");
const notesRepository = require("../repositories/notes.repository.js");
const { broadcastSyncEvent } = require("./sync.service.js");
const { HttpError } = require("../shared/http-error.js");

async function getAllWithNoteCounts() {
  return sectionsRepository.getAllWithNoteCounts();
}

async function createSection({ title, _id, order }) {
  const sections = await sectionsRepository.getAll();
  const section = await sectionsRepository.create({
    _id: _id || title.toLowerCase().replace(/\s+/g, "-"),
    title,
    order: order ?? Math.max(-1, ...sections.map((other) => other.order ?? 0)) + 1,
  });
  if (!section) throw new HttpError(409, "A section with this name already exists");
  await broadcastSyncEvent({ domain: "sections", action: "create", id: section._id });
  return section;
}

async function moveNotesToDefault(sectionId) {
  for (const noteId of await notesRepository.getIdsInSection(sectionId)) {
    await notesRepository.moveToSection(noteId, "default");
  }
}

async function deleteSection(id) {
  await sectionsRepository.initializeDefaultSection();
  await moveNotesToDefault(id);
  const result = await sectionsRepository.remove(id);
  if (result.deletedCount === 0) return result;
  // No note can enter a section that is gone, so this second pass catches the
  // last ones that arrived during the first.
  await moveNotesToDefault(id);
  await broadcastSyncEvent({ domain: "notes", action: "update" });
  return result;
}

async function updateSection({ _id, title, order }) {
  const result = await sectionsRepository.update({ _id, title, order });
  if (result.modified === 0) throw new HttpError(404, "Section not found");
  await broadcastSyncEvent({ domain: "sections", action: "update", id: _id });
  return result;
}

async function initializeDefaultSection() {
  return sectionsRepository.initializeDefaultSection();
}

async function updateOrder(orderedIds) {
  const result = await sectionsRepository.updateOrder(orderedIds);
  await broadcastSyncEvent({ domain: "sections", action: "reorder" });
  return result;
}

module.exports = {
  getAllWithNoteCounts,
  createSection,
  deleteSection,
  updateSection,
  updateOrder,
  initializeDefaultSection,
};
