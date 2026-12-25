// An expected failure. The error handler answers with this status and message.
class HttpError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

module.exports = { HttpError };
