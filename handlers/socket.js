const { verifySocketTicket } = require("../middleware/jwt.config.js");
const connections = require("../repositories/socketConnections.repository.js");
const { sendToGatewaySocket } = require("../realtime/gateway-socket.js");

// The routes of the WebSocket API. Clients open a socket with a ticket from
// POST /api/auth/ws-ticket. Local runs use realtime/local-socket.js instead.
const routes = {
  $connect: async (id, { queryStringParameters }) => {
    if (!verifySocketTicket(queryStringParameters?.ticket)) return { statusCode: 401 };
    await connections.add(id);
  },
  $disconnect: async (id) => {
    await connections.remove(id);
  },
  // Answered through the same call that announces changes, so a client that
  // hears back knows that changes reach it too.
  ping: async (id) => {
    await sendToGatewaySocket(id, { type: "pong" });
  },
};

async function handler(event) {
  const { routeKey, connectionId } = event.requestContext;
  return (await routes[routeKey](connectionId, event)) ?? { statusCode: 200 };
}

module.exports = { handler };
