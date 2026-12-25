const { deliverDueReminders } = require("./reminderDelivery.service.js");

let schedulerInterval = null;

// Local stand-in for the EventBridge rule that runs handlers/reminder.js.
function startScheduler(intervalMs = 60000) {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
  }

  schedulerInterval = setInterval(async () => {
    try {
      await deliverDueReminders();
    } catch (error) {
      // Log but don't crash the scheduler
      console.error("Reminder scheduler error:", error.message);
    }
  }, intervalMs);

  console.log(`Reminder scheduler started (every ${intervalMs / 1000}s)`);
}

function stopScheduler() {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    console.log("Reminder scheduler stopped");
  }
}

module.exports = { startScheduler, stopScheduler };
