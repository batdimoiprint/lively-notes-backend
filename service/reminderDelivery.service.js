const calendarNotesService = require("./calendarNotes.service.js");
const pushService = require("./push.service.js");

const MINUTE = 60 * 1000;
const REPEAT_MS = {
  "5m": 5 * MINUTE,
  "15m": 15 * MINUTE,
  "30m": 30 * MINUTE,
  "1h": 60 * MINUTE,
  "1d": 24 * 60 * MINUTE,
};

function nextReminderAt(note) {
  const step = REPEAT_MS[note.reminderInterval];
  if (!step) return null;
  const last = new Date(note.reminderAt).getTime();
  const missed = Math.floor((Date.now() - last) / step);
  return new Date(last + (Math.max(missed, 0) + 1) * step).toISOString();
}

async function deliver(note) {
  const results = await pushService.sendToAll({
    title: `📅 Reminder: ${note.title}`,
    body: note.body || "You have a calendar note reminder!",
    url: "/calendar",
    tag: `reminder-${note._id}`,
  });
  // Leave the reminder due when every device failed, so the next run tries
  // again. Expired devices are removed as they fail, so this cannot repeat
  // forever. Having no devices at all is not a failure.
  if (results.length > 0 && !results.some((result) => result.success)) {
    throw new Error(`no device received it: ${results[0].error}`);
  }

  const reminderAt = nextReminderAt(note);
  if (reminderAt) {
    await calendarNotesService.updateNote({ _id: note._id, reminderAt });
  } else {
    await calendarNotesService.markReminderSent(note._id);
  }
}

// Sends every due reminder. One failure does not hold back the others.
async function deliverDueReminders() {
  const due = await calendarNotesService.getDueReminders();
  for (const note of due) {
    try {
      await deliver(note);
    } catch (error) {
      console.error(`Reminder ${note._id} not delivered:`, error.message);
    }
  }
  return due.length;
}

module.exports = { deliverDueReminders };
