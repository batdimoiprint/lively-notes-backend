const { WebSocketServer, WebSocket } = require("ws");
const { onSyncEvent } = require("../service/sync.service.js");
const { verifySocketTicket } = require("../middleware/jwt.config.js");

const SOCKET_PATH = "/ws";
const HEARTBEAT_MS = 30 * 1000;

// Realtime transport for the local server: every open socket gets each sync
// event. Clients open it with a ticket from POST /api/auth/ws-ticket.
function attachLocalSocket(server) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  server.on("upgrade", (req, socket, head) => {
    const { pathname, searchParams } = new URL(req.url, "http://localhost");
    if (pathname !== SOCKET_PATH || !verifySocketTicket(searchParams.get("ticket"))) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(req, socket, head, (client) => {
      sockets.emit("connection", client, req);
    });
  });

  sockets.on("connection", (client) => {
    client.isAlive = true;
    client.on("pong", () => {
      client.isAlive = true;
    });
    client.on("error", (err) => console.error("Socket error:", err.message));
    client.on("message", (data) => {
      // Browsers cannot send protocol pings, so the client asks this way.
      if (String(data) === JSON.stringify({ action: "ping" })) {
        client.send(JSON.stringify({ type: "pong" }));
      }
    });
  });

  // Phones drop off the network without closing, so drop sockets that stop
  // answering.
  const heartbeat = setInterval(() => {
    for (const client of sockets.clients) {
      if (!client.isAlive) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, HEARTBEAT_MS);

  const stopListening = onSyncEvent((event) => {
    const message = JSON.stringify({ type: "sync", ...event });
    for (const client of sockets.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(message);
    }
  });

  server.on("close", () => {
    clearInterval(heartbeat);
    stopListening();
    for (const client of sockets.clients) client.terminate();
  });
}

module.exports = { attachLocalSocket };
