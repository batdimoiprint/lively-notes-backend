const apify_api = require("../api/axiosInstance");
const { getApifyClient } = require("../config/apify.client");
const cloudinary = require("./cloudinary.controller");
const { broadcastSyncEvent } = require("../service/sync.service.js");
const igUsernameService = require("../service/igusername.service");
const apifyService = require("../service/apifyService");

async function getScrappedPictures(req, res) {
  // TODO:  add validation for date ranges of fetch so no same content will be uploaded
  // Each scrapping is every monday
  // The token goes in a header: an address ends up in error messages and logs.
  const { data } = await apify_api.get("/datasets/h9ofgfAhb0tFXKlzt/items", {
    headers: { Authorization: `Bearer ${process.env.APIFY_PAT}` },
  });
  const folders = ["Sana", "Momo", "Liz"];
  // Lambda stops when the answer is sent, so the uploads have to end before it.
  await Promise.all(
    folders.flatMap((folder, index) =>
      (data[index]?.images ?? []).map((image) =>
        cloudinary.uploadScrappedPictures({ image, folder }),
      ),
    ),
  );

  res.status(200).json({ message: "Images Stored All to sana only for now" });
}

async function getActorInfo(req, res) {
  try {
    const actor = await getApifyClient().actor("apify/instagram-scraper").get();
    res.status(200).json(actor);
    console.log(actor); // Get actor metadata
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: error.message });
  }
}

async function runActor(req, res) {
  try {
    const username = req.body.username;

    if (!username || typeof username !== "string" || !username.trim()) {
      return res.status(400).json({
        message: "username is required",
      });
    }

    const result = await apifyService.scrapeAndStoreUsernames([username]);

    if (!result.found) {
      return res.status(404).json({
        message: result.message,
      });
    }

    if (result.insertedCount > 0 || (result.updatedCount ?? 0) > 0) {
      await broadcastSyncEvent({ domain: "igPosts", action: "update" });
    }

    return res.status(200).json({
      message: result.message ?? "Success",
      insertedCount: result.insertedCount,
      updatedCount: result.updatedCount ?? 0,
      skippedDuplicateCount: result.skippedDuplicateCount ?? 0,
      data: result.data,
    });
  } catch (error) {
    return res.status(500).json({
      message: error.message,
    });
  }
}

async function refreshActors(req, res) {
  try {
    const userId = req.user?.userId;
    const result = await igUsernameService.listIgUsernames(userId);

    if (result.notFound) {
      return res.status(404).json({ message: "User not found" });
    }

    const usernames = Array.isArray(result.data)
      ? result.data
          .map((entry) => entry?.igUsername)
          .filter((value) => typeof value === "string" && value.trim())
      : [];

    if (usernames.length === 0) {
      return res.status(404).json({ message: "No ig usernames configured" });
    }

    const scrapeResult = await apifyService.scrapeAndStoreUsernames(usernames);

    if (!scrapeResult.found) {
      return res.status(200).json({
        message: scrapeResult.message || "Failed to scrub any new posts",
        skippedUsernames: usernames,
      });
    }

    if (scrapeResult.insertedCount > 0 || (scrapeResult.updatedCount ?? 0) > 0) {
      await broadcastSyncEvent({ domain: "igPosts", action: "update" });
    }

    return res.status(200).json({
      message: "Refresh complete",
      insertedCount: scrapeResult.insertedCount,
      updatedCount: scrapeResult.updatedCount ?? 0,
      refreshedUsernames: scrapeResult.usernames,
      skippedDuplicateCount: scrapeResult.skippedDuplicateCount ?? 0,
      skippedUsernames: [],
    });
  } catch (error) {
    return res.status(500).json({
      message: error.message,
    });
  }
}

async function getDataset(req, res) {
  try {
    const { items } = await getApifyClient().dataset(req.body.runID).listItems();
    // console.log(items);
    res.status(200).json({ items });
  } catch (error) {
    res.status(500).json(error);
    console.log(error);
    throw error;
  }
}

module.exports = { getScrappedPictures, getActorInfo, getDataset, runActor, refreshActors };
