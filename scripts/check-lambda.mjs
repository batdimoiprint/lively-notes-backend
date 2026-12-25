// Loads every function that build-lambda.mjs has bundled, with invented secrets
// from a stand-in for Parameter Store. Fails when one does not load, for
// example because a package needs a file that the bundle does not hold.
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { REQUIRED } from "../shared/load-secrets.mjs";

// The cloudinary package checks the form of its value as it loads.
const Parameters = REQUIRED.map((Name) => ({ Name, Value: "cloudinary://none:none@none" }));
const server = createServer((req, res) => res.end(JSON.stringify({ Parameters })));
await once(server.listen(0, "127.0.0.1"), "listening");

Object.assign(process.env, {
  NODE_ENV: "production",
  AWS_REGION: "ap-southeast-1",
  AWS_ACCESS_KEY_ID: "none",
  AWS_SECRET_ACCESS_KEY: "none",
  AWS_ENDPOINT_URL_SSM: `http://127.0.0.1:${server.address().port}`,
  SSM_SECRETS_PATH: "/none",
});

const folder = path.resolve(import.meta.dirname, "../dist/lambda");
for (const file of readdirSync(folder)) {
  const { handler } = await import(path.join(folder, file));
  if (typeof handler !== "function") throw new Error(`${file} has no handler`);
  console.log(`${file} loads`);
}
process.exit();
