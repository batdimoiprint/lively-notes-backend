// True for a real calendar date written as YYYY-MM-DD.
function isValidDateString(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // Date rolls impossible days over (2026-02-31 becomes 2026-03-03).
  return !isNaN(date) && date.toISOString().startsWith(value);
}

module.exports = { isValidDateString };
