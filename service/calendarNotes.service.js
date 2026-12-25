const calendarNotesRepository = require("../repositories/calendarNotes.repository.js");
const { isValidId } = require("../repositories/repository.util.js");
const { broadcastSyncEvent } = require("./sync.service.js");
const { HttpError } = require("../shared/http-error.js");

async function getAll() {
  return calendarNotesRepository.getAll();
}

async function getByMonth(year, month) {
  // month is 1-based (1=Jan, 12=Dec)
  return calendarNotesRepository.getByMonth(year, month);
}

async function createNote(payload) {
  const result = await calendarNotesRepository.create({
    title: payload.title,
    body: payload.body,
    date: payload.date, // "YYYY-MM-DD"
    reminderAt: payload.reminderAt ? new Date(payload.reminderAt) : null,
    reminderInterval: payload.reminderInterval || "once",
    reminderSent: false,
    isWholeDay: !!payload.isWholeDay,
    createdAt: new Date(),
  });
  await broadcastSyncEvent({ domain: "calendarNotes", action: "create", id: result._id });
  return result;
}

async function updateNote(payload) {
  const updateFields = {};
  if (payload.title !== undefined) updateFields.title = payload.title;
  if (payload.body !== undefined) updateFields.body = payload.body;
  if (payload.date !== undefined) updateFields.date = payload.date;
  if (payload.reminderAt !== undefined) {
    updateFields.reminderAt = payload.reminderAt
      ? new Date(payload.reminderAt)
      : null;
    // Reset reminderSent if reminder time is changed
    updateFields.reminderSent = false;
  }
  if (payload.reminderInterval !== undefined) {
    updateFields.reminderInterval = payload.reminderInterval || "once";
  }
  if (payload.isWholeDay !== undefined) {
    updateFields.isWholeDay = !!payload.isWholeDay;
  }

  const result = await calendarNotesRepository.update(payload._id, updateFields);
  if (result.modified === 0) throw new HttpError(404, "Calendar note not found");
  await broadcastSyncEvent({ domain: "calendarNotes", action: "update", id: payload._id });
  return result;
}

async function deleteNote(id) {
  const result = await calendarNotesRepository.remove(id);
  if (result.deletedCount > 0) {
    await broadcastSyncEvent({ domain: "calendarNotes", action: "delete", id });
  }
  return result;
}

async function getDueReminders() {
  return calendarNotesRepository.getDueReminders();
}

async function markReminderSent(id) {
  const result = await calendarNotesRepository.markReminderSent(id);
  await broadcastSyncEvent({ domain: "calendarNotes", action: "update", id });
  return result;
}

module.exports = {
  getAll,
  getByMonth,
  createNote,
  updateNote,
  deleteNote,
  getDueReminders,
  markReminderSent,
  isValidId,
};
