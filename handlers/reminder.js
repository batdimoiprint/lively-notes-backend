const path = require("path");
const envFile =
  process.env.NODE_ENV === "production"
    ? ".env"
    : process.env.NODE_ENV === "staging"
      ? ".env.staging"
      : ".env.local";
require("dotenv").config({ path: path.resolve(__dirname, "../", envFile) });

const { deliverDueReminders } = require("../service/reminderDelivery.service.js");

const handler = async () => {
  console.log("Reminder Worker Cron triggered at", new Date().toISOString());
  const count = await deliverDueReminders();
  console.log(`Processed ${count} due reminders.`);
  return { statusCode: 200, body: "Done" };
};

module.exports = { handler };
