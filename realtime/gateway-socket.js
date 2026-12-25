const {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} = require("@aws-sdk/client-apigatewaymanagementapi");
const connections = require("../repositories/socketConnections.repository.js");

// Realtime transport on AWS. API Gateway holds the sockets, handlers/socket.js
// keeps the list of them, and every function that stores a change posts to all.
const gateway = new ApiGatewayManagementApiClient({
  endpoint: process.env.WS_URL?.replace(/^ws/, "http"),
});

const OPENING_MS = 30 * 1000;

async function sendToGatewaySocket(ConnectionId, message) {
  await gateway.send(new PostToConnectionCommand({ ConnectionId, Data: JSON.stringify(message) }));
}

async function sendToAllGatewaySockets(event) {
  const sockets = await connections.getAll();
  const deliveries = await Promise.allSettled(
    sockets.map(async ({ id, connectedAt }) => {
      try {
        await sendToGatewaySocket(id, { type: "sync", ...event });
      } catch (error) {
        if (error.name !== "GoneException") throw error;
        // One that is still opening answers the same way. Keep it: the client
        // loads everything once it is open.
        if (Date.now() - connectedAt > OPENING_MS) await connections.remove(id);
      }
    })
  );
  const failed = deliveries.filter(({ status }) => status === "rejected");
  if (failed.length > 0) {
    throw new Error(`${failed.length} of ${sockets.length} sockets were not reached`, {
      cause: failed[0].reason,
    });
  }
}

module.exports = { sendToGatewaySocket, sendToAllGatewaySockets };
