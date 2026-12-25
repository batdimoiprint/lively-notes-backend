const settingsRepository = require("../repositories/settings.repository.js");
const { broadcastSyncEvent } = require("./sync.service.js");

async function getSettings() {
  return settingsRepository.getSettings();
}

async function resetSettingsPost(payload) {
  const settings = await settingsRepository.resetSettings(payload);
  await broadcastSyncEvent({ domain: "settings", action: "update" });
  return settings;
}

async function patchSettings(payload) {
  const result = await settingsRepository.patchSettings(payload);
  if (result.modified > 0) {
    await broadcastSyncEvent({ domain: "settings", action: "update" });
  }
  return result;
}

module.exports = {
  getSettings,
  resetSettingsPost,
  patchSettings,
};
