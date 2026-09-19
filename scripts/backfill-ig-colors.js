/**
 * Backfill color analysis data for existing Instagram post images.
 *
 * For each post whose cloudinaryPics entries lack colors/predominant, calls
 * cloudinary.uploader.explicit(public_id, { type: "upload", colors: true })
 * and writes the result back to both MongoDB (ig_posts) and DynamoDB
 * (lively-notes-ig-posts).
 *
 * Idempotent: posts that already have color data are skipped.
 *
 * Usage:
 *   node scripts/backfill-ig-colors.js                # full run
 *   node scripts/backfill-ig-colors.js --dry-run      # scan only
 *   node scripts/backfill-ig-colors.js --limit=5      # process 5 posts
 *   node scripts/backfill-ig-colors.js --concurrency=3
 */
const envFile =
  process.env.NODE_ENV === "production"
    ? ".env"
    : process.env.NODE_ENV === "staging"
      ? ".env.staging"
      : ".env.local";
require("dotenv").config({ path: envFile, quiet: true });

const mongoClient = require("../db/db.js");
const { UpdateCommand, ScanCommand } = require("@aws-sdk/lib-dynamodb");
const { docClient, TABLES } = require("../db/dynamo.js");
const cloudinary = require("../config/cloudinary.config.js");

const myDB = mongoClient.db("livelydesktopnotes");
const igPostsCollection = myDB.collection("ig_posts");

// --- CLI flags ---
const DRY_RUN = process.argv.includes("--dry-run");
const LIMIT = (() => {
  const arg = process.argv.find((a) => a.startsWith("--limit="));
  return arg ? parseInt(arg.split("=")[1], 10) : Infinity;
})();
// ponytail: concurrency of 5 is safe for Cloudinary free tier; increase if on paid plan
const CONCURRENCY = (() => {
  const arg = process.argv.find((a) => a.startsWith("--concurrency="));
  return arg ? parseInt(arg.split("=")[1], 10) : 5;
})();

function needsColors(pic) {
  return (
    pic.public_id &&
    (!Array.isArray(pic.colors) || pic.colors.length === 0) &&
    (!Array.isArray(pic.predominant) || pic.predominant.length === 0)
  );
}

async function fetchColors(publicId) {
  const result = await cloudinary.uploader.explicit(publicId, {
    type: "upload",
    colors: true,
  });
  return {
    colors: result.colors || [],
    predominant: result.predominant?.cloudinary || [],
  };
}

async function updateMongo(url, cloudinaryPics) {
  await igPostsCollection.updateOne(
    { url },
    { $set: { cloudinaryPics } },
  );
}

async function updateDynamo(url, cloudinaryPics) {
  try {
    await docClient.send(
      new UpdateCommand({
        TableName: TABLES.igPosts,
        Key: { url },
        UpdateExpression: "SET cloudinaryPics = :pics",
        ConditionExpression: "attribute_exists(#u)",
        ExpressionAttributeNames: { "#u": "url" },
        ExpressionAttributeValues: { ":pics": cloudinaryPics },
      }),
    );
  } catch (err) {
    console.error(`[dynamo-write-failed] backfill(${url}):`, err.message);
  }
}

// Simple concurrency limiter — no extra dependency needed.
async function mapWithConcurrency(items, concurrency, fn) {
  const results = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

(async () => {
  console.log(
    `Backfill IG color metadata${DRY_RUN ? " (dry run)" : ""}` +
    `${LIMIT < Infinity ? ` — limit: ${LIMIT}` : ""}` +
    ` — concurrency: ${CONCURRENCY}` +
    ` — using ${envFile}`,
  );

  // Scan all posts from MongoDB (authoritative source)
  const allPosts = await igPostsCollection.find({}).toArray();
  console.log(`Total posts in MongoDB: ${allPosts.length}`);

  // Filter to posts that need color backfill
  const postsNeedingColors = allPosts.filter((post) =>
    Array.isArray(post.cloudinaryPics) &&
    post.cloudinaryPics.some(needsColors),
  );

  console.log(`Posts needing color backfill: ${postsNeedingColors.length}`);

  const totalImages = postsNeedingColors.reduce(
    (sum, post) => sum + post.cloudinaryPics.filter(needsColors).length,
    0,
  );
  console.log(`Total images to analyze: ${totalImages}`);

  if (DRY_RUN) {
    console.log("\nDry run complete — no API calls or database writes made.");
    await mongoClient.close();
    process.exit(0);
  }

  const toProcess = postsNeedingColors.slice(0, LIMIT);
  let processedPosts = 0;
  let processedImages = 0;
  let errorCount = 0;

  await mapWithConcurrency(toProcess, CONCURRENCY, async (post, idx) => {
    const url = post.url;
    try {
      const updatedPics = await Promise.all(
        post.cloudinaryPics.map(async (pic) => {
          if (!needsColors(pic)) return pic;

          try {
            const colorData = await fetchColors(pic.public_id);
            processedImages++;
            return { ...pic, ...colorData };
          } catch (err) {
            console.error(`  Error fetching colors for ${pic.public_id}: ${err.message}`);
            errorCount++;
            return pic; // leave unchanged on error
          }
        }),
      );

      await updateMongo(url, updatedPics);
      await updateDynamo(url, updatedPics);

      processedPosts++;
      console.log(
        `  [${processedPosts}/${toProcess.length}] ${url} — ` +
        `${updatedPics.filter((p) => p.colors?.length).length} images colored`,
      );
    } catch (err) {
      errorCount++;
      console.error(`  Error processing post ${url}: ${err.message}`);
    }
  });

  console.log(
    `\nBackfill complete:` +
    `\n  Posts processed: ${processedPosts}` +
    `\n  Images analyzed: ${processedImages}` +
    `\n  Errors: ${errorCount}`,
  );

  await mongoClient.close();
  process.exit(errorCount > 0 ? 1 : 0);
})().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
