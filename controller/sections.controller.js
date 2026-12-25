const sectionsService = require("../service/sections.service");

async function listSections(req, res, next) {
  try {
    const sections = await sectionsService.getAllWithNoteCounts();
    res.status(200).json(sections);
  } catch (err) {
    next(err);
  }
}

async function createSection(req, res, next) {
  try {
    const { title, _id, order } = req.body;
    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (_id !== undefined && (typeof _id !== "string" || !_id)) {
      return res.status(400).json({ error: "_id must be a string" });
    }
    if (order !== undefined && !Number.isFinite(order)) {
      return res.status(400).json({ error: "order must be a number" });
    }
    const section = await sectionsService.createSection({ title: title.trim(), _id, order });
    res.status(201).json(section);
  } catch (err) {
    next(err);
  }
}

async function deleteSection(req, res, next) {
  try {
    const sectionId = req.body._id;

    if (!sectionId || typeof sectionId !== "string") {
      return res.status(400).json({ error: "Section ID is required" });
    }

    if (sectionId === "default") {
      return res.status(400).json({ error: "Cannot delete default section" });
    }

    const remove = await sectionsService.deleteSection(sectionId);

    if (remove.deletedCount === 0) {
      return res.status(404).json({ error: "Section not found" });
    }

    res.status(200).json(remove);
  } catch (err) {
    next(err);
  }
}

async function updateSection(req, res, next) {
  try {
    const { _id, title, order } = req.body;

    if (!_id || typeof _id !== "string") {
      return res.status(400).json({ error: "Section ID is required" });
    }
    if (title === undefined && order === undefined) {
      return res.status(400).json({ error: "Nothing to update" });
    }
    if (title !== undefined && (typeof title !== "string" || !title.trim())) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (order !== undefined && !Number.isFinite(order)) {
      return res.status(400).json({ error: "order must be a number" });
    }

    const update = await sectionsService.updateSection({ _id, title: title?.trim(), order });
    res.status(200).json(update);
  } catch (error) {
    next(error);
  }
}

async function initializeSections(req, res, next) {
  try {
    await sectionsService.initializeDefaultSection();
    res.status(200).json({ message: "Sections initialized" });
  } catch (err) {
    next(err);
  }
}

async function reorderSections(req, res, next) {
  try {
    const { orderedIds } = req.body;

    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ error: "orderedIds must be a non-empty array" });
    }
    if (!orderedIds.every((id) => typeof id === "string" && id)) {
      return res.status(400).json({ error: "orderedIds must hold section ids" });
    }

    const result = await sectionsService.updateOrder(orderedIds);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = { listSections, createSection, deleteSection, updateSection, initializeSections, reorderSections };
