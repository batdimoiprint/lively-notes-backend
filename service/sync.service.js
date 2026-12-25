const syncStateRepository = require("../repositories/syncState.repository.js");

const listeners = new Set();

// Calls listener(event) after every change. Returns a function that stops it.
function onSyncEvent(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// On AWS every function posts to the sockets that API Gateway holds. Locally
// realtime/local-socket.js listens instead.
if (process.env.WS_URL) {
  onSyncEvent(require("../realtime/gateway-socket.js").sendToAllGatewaySockets);
}

// Announces a stored change to every connected client. Awaited by callers,
// because Lambda freezes the process as soon as the response is sent. A failed
// announcement is logged and never fails the write that caused it.
async function broadcastSyncEvent({ domain, action, id }) {
  const event = {
    domain,
    action,
    id: id ? String(id) : null,
    timestamp: Date.now(),
  };

  const deliveries = await Promise.allSettled([
    syncStateRepository.save({ lastEventTimestamp: event.timestamp, lastEvent: event }),
    ...[...listeners].map(async (listener) => listener(event)),
  ]);
  for (const { reason } of deliveries) {
    if (reason) console.error("Failed to announce change:", reason);
  }
}

// For clients that poll instead of holding a socket.
async function getSyncStatus() {
  const state = await syncStateRepository.get();
  return {
    lastEventTimestamp: state?.lastEventTimestamp ?? 0,
    lastEvent: state?.lastEvent ?? null,
  };
}

module.exports = { onSyncEvent, broadcastSyncEvent, getSyncStatus };
