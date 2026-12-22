import { SSMClient, paginateGetParametersByPath } from "@aws-sdk/client-ssm";

const REQUIRED = [
  "ACCESS_TOKEN_SECRET",
  "REFRESH_TOKEN_SECRET",
  "MONGODB_URI",
  "APIFY_PAT",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_URL",
  "VAPID_PRIVATE_KEY",
];

// Copies every SecureString under SSM_SECRETS_PATH into process.env. Must finish
// before any app module loads, because those read process.env at require time.
export async function loadSecrets() {
  const path = process.env.SSM_SECRETS_PATH;
  if (!path) throw new Error("SSM_SECRETS_PATH must be set");

  const pages = paginateGetParametersByPath(
    { client: new SSMClient({}) },
    { Path: path, WithDecryption: true },
  );
  const loaded = {};
  for await (const page of pages) {
    for (const { Name, Value } of page.Parameters ?? []) {
      loaded[Name.split("/").pop()] = Value;
    }
  }

  const missing = REQUIRED.filter((name) => !loaded[name]);
  if (missing.length) throw new Error(`Missing in ${path}: ${missing.join(", ")}`);
  Object.assign(process.env, loaded);
}
