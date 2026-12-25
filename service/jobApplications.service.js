const jobApplicationsRepository = require("../repositories/jobApplications.repository.js");
const { isValidId, newId } = require("../repositories/repository.util.js");
const { broadcastSyncEvent } = require("./sync.service.js");
const { HttpError } = require("../shared/http-error.js");

const STATUS_VALUES = [
  "applied",
  "screening",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
  "viewed",
  "ghosted",
];

function isValidStatus(status) {
  return STATUS_VALUES.includes(status);
}

// Stages are fully user-defined subitems; each keeps a stable server/client
// id so the frontend can PATCH the whole array without losing identity.
function normalizeStages(stages) {
  if (!Array.isArray(stages)) return [];
  return stages
    .filter((s) => s && typeof s.title === "string" && s.title.trim())
    .map((s) => ({
      id: typeof s.id === "string" && s.id ? s.id : newId(),
      title: s.title.trim(),
      ...(typeof s.link === "string" && s.link ? { link: s.link } : {}),
      ...(typeof s.body === "string" && s.body ? { body: s.body } : {}),
    }));
}

async function getAll() {
  return jobApplicationsRepository.getAll();
}

async function createJob(payload) {
  const result = await jobApplicationsRepository.create({
    company: payload.company,
    position: payload.position,
    dateApplied: payload.dateApplied, // "YYYY-MM-DD"
    preferredRank: payload.preferredRank !== undefined ? payload.preferredRank : null,
    status: payload.status || "applied",
    link: payload.link || "",
    reference: payload.reference || "",
    notes: payload.notes || "",
    stages: normalizeStages(payload.stages),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await broadcastSyncEvent({ domain: "jobApplications", action: "create", id: result._id });
  return result;
}

async function updateJob(payload) {
  const updateFields = {};
  if (payload.company !== undefined) updateFields.company = payload.company;
  if (payload.position !== undefined) updateFields.position = payload.position;
  if (payload.dateApplied !== undefined) updateFields.dateApplied = payload.dateApplied;
  if (payload.preferredRank !== undefined) updateFields.preferredRank = payload.preferredRank;
  if (payload.status !== undefined) updateFields.status = payload.status || "applied";
  if (payload.link !== undefined) updateFields.link = payload.link;
  if (payload.reference !== undefined) updateFields.reference = payload.reference;
  if (payload.notes !== undefined) updateFields.notes = payload.notes;
  if (payload.stages !== undefined) {
    updateFields.stages = normalizeStages(payload.stages);
  }
  updateFields.updatedAt = new Date().toISOString();

  const result = await jobApplicationsRepository.update(payload._id, updateFields);
  if (result.modified === 0) throw new HttpError(404, "Job application not found");
  await broadcastSyncEvent({ domain: "jobApplications", action: "update", id: payload._id });
  return result;
}

async function deleteJob(id) {
  const result = await jobApplicationsRepository.remove(id);
  if (result.deletedCount > 0) {
    await broadcastSyncEvent({ domain: "jobApplications", action: "delete", id });
  }
  return result;
}

module.exports = {
  getAll,
  createJob,
  updateJob,
  deleteJob,
  isValidId,
  isValidStatus,
  STATUS_VALUES,
};
