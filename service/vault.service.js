const fs = require("fs/promises");
const path = require("path");
const { S3Client, GetObjectCommand, paginateListObjectsV2 } = require("@aws-sdk/client-s3");
const { HttpError } = require("../shared/http-error.js");

// Read-only access to the Markdown memory vault. The files live in S3 and are
// written by other tools. VAULT_DIR replaces the bucket with a local folder.

// Accepts only visible Markdown files inside the vault: no empty, ".", "..",
// or dot-prefixed path segments.
function isVaultPath(value) {
  return (
    typeof value === "string" &&
    value.endsWith(".md") &&
    !/[\\\0]/.test(value) &&
    value.split("/").every((segment) => segment && !segment.startsWith("."))
  );
}

function folderSource(dir) {
  const root = path.resolve(__dirname, "..", dir);
  return {
    async list() {
      const names = await fs.readdir(root, { recursive: true });
      return Promise.all(
        names.filter(isVaultPath).map(async (name) => {
          const { size, mtime } = await fs.stat(path.join(root, name));
          return { path: name, size, updatedAt: mtime.toISOString() };
        })
      );
    },
    async read(name) {
      const file = path.join(root, name);
      try {
        const [content, { mtime }] = await Promise.all([fs.readFile(file, "utf8"), fs.stat(file)]);
        return { path: name, content, updatedAt: mtime.toISOString() };
      } catch (err) {
        if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
        throw err;
      }
    },
  };
}

function bucketSource(Bucket) {
  // A profile is only for local runs. On Lambda the function's role applies.
  const client = new S3Client({
    region: process.env.AWS_REGION || "ap-southeast-1",
    ...(process.env.VAULT_AWS_PROFILE ? { profile: process.env.VAULT_AWS_PROFILE } : {}),
  });
  return {
    async list() {
      const files = [];
      for await (const page of paginateListObjectsV2({ client }, { Bucket })) {
        for (const { Key, Size, LastModified } of page.Contents ?? []) {
          if (isVaultPath(Key)) {
            files.push({ path: Key, size: Size, updatedAt: LastModified.toISOString() });
          }
        }
      }
      return files;
    },
    async read(name) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket, Key: name }));
        return {
          path: name,
          content: await object.Body.transformToString(),
          updatedAt: object.LastModified.toISOString(),
        };
      } catch (err) {
        if (err.name === "NoSuchKey") return null;
        throw err;
      }
    },
  };
}

const { VAULT_DIR, VAULT_S3_BUCKET } = process.env;
const source = VAULT_DIR
  ? folderSource(VAULT_DIR)
  : VAULT_S3_BUCKET
    ? bucketSource(VAULT_S3_BUCKET)
    : null;

function requireSource() {
  if (!source) throw new HttpError(404, "No vault is configured");
  return source;
}

async function listFiles() {
  const files = await requireSource().list();
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function readFile(name) {
  if (!isVaultPath(name)) throw new HttpError(400, "Invalid path");
  const file = await requireSource().read(name);
  if (!file) throw new HttpError(404, "File not found");
  return file;
}

module.exports = { listFiles, readFile };
