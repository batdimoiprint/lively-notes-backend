import { loadSecrets } from "../shared/load-secrets.mjs";

await loadSecrets();
const { default: service } = await import("../handlers/auth.js");

export const handler = service.handler;
