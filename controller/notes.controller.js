const notesService = require("../service/notes.service");
const syncService = require("../service/sync.service");

function isOptionalText(value) {
  return value === undefined || typeof value === "string";
}

async function listNotes(req, res, next) {
  try {
    const notes = await notesService.getAll();
    res.status(200).json(notes);
  } catch (err) {
    next(err);
  }
}

async function getSyncStatus(req, res, next) {
  try {
    res.status(200).json(await syncService.getSyncStatus());
  } catch (err) {
    next(err);
  }
}

async function searchNotes(req, res, next) {
  try {
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (query.length < 2) return res.status(200).json([]);
    const notes = await notesService.searchNotes(query);
    res.status(200).json(notes);
  } catch (err) {
    next(err);
  }
}

async function createNote(req, res, next) {
  try {
    const { _id, title, body, sectionId } = req.body;

    if (_id !== undefined && !notesService.isValidId(_id)) {
      return res.status(400).json({ error: "Invalid Format" });
    }
    if (![title, body, sectionId].every(isOptionalText)) {
      return res.status(400).json({ error: "title, body and sectionId must be strings" });
    }
    if (!title?.trim() && !body?.trim()) {
      return res.status(400).json({ error: "Title or body is required" });
    }

    const note = await notesService.createNote({
      _id,
      title: title ?? "",
      body: body ?? "",
      sectionId: sectionId || undefined,
    });
    res.status(201).json(note);
  } catch (err) {
    next(err);
  }
}

async function deleteNote(req, res, next) {
  try {
    const resourceId = req.body._id;

    if (!notesService.isValidId(resourceId)) {
      return res.status(400).json({ error: "Invalid Format" });
    }

    const remove = await notesService.deleteNote(resourceId);

    if (remove.deletedCount === 0) {
      return res.status(404).json({ error: "Note not found" });
    }

    res.status(200).json(remove);
  } catch (err) {
    next(err);
  }
}

async function editNotes(req, res, next) {
  try {
    const { _id, title, body, sectionId, baseRevision } = req.body;

    if (!notesService.isValidId(_id)) {
      return res.status(400).json({ error: "Invalid Format" });
    }
    const changes = [title, body, sectionId];
    if (!changes.every(isOptionalText)) {
      return res.status(400).json({ error: "title, body and sectionId must be strings" });
    }
    if (changes.every((value) => value === undefined)) {
      return res.status(400).json({ error: "Nothing to update" });
    }
    if (baseRevision !== undefined && !(Number.isInteger(baseRevision) && baseRevision >= 0)) {
      return res.status(400).json({ error: "baseRevision must be a whole number" });
    }

    const update = await notesService.updateNote({ _id, title, body, sectionId, baseRevision });
    res.status(200).json(update);
  } catch (error) {
    next(error);
  }
}

async function reorderNotes(req, res, next) {
  try {
    const { orderedIds } = req.body;

    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ error: "orderedIds must be a non-empty array" });
    }

    for (const id of orderedIds) {
      if (!notesService.isValidId(id)) {
        return res.status(400).json({ error: `Invalid ID format: ${id}` });
      }
    }

    const result = await notesService.updateOrder(orderedIds);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

async function moveNoteToSection(req, res, next) {
  try {
    const { noteId, sectionId } = req.body;

    if (!noteId || !sectionId || typeof sectionId !== "string") {
      return res.status(400).json({ error: "noteId and sectionId are required" });
    }

    if (!notesService.isValidId(noteId)) {
      return res.status(400).json({ error: "Invalid noteId format" });
    }

    const result = await notesService.moveToSection(noteId, sectionId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listNotes,
  getSyncStatus,
  searchNotes,
  createNote,
  deleteNote,
  editNotes,
  reorderNotes,
  moveNoteToSection,
};
