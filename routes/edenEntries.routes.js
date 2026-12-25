const express = require("express");
const edenEntriesController = require("../controller/edenEntries.controller.js");

const router = express.Router();

/**
 * @swagger
 * components:
 *   schemas:
 *     EdenEntry:
 *       type: object
 *       properties:
 *         _id:
 *           type: string
 *         title:
 *           type: string
 *           example: "TASKS 12-26-26"
 *         date:
 *           type: string
 *           example: "2026-12-26"
 *         whatIdidLastWorkday:
 *           type: string
 *         whatIWillDoToday:
 *           type: string
 *         blockers:
 *           type: string
 *         notes:
 *           type: string
 * /api/eden:
 *   get:
 *     tags: [EDEN Notebook]
 *     summary: List the standup entries, newest day first
 *     responses:
 *       200:
 *         description: Entries. Imported ones that were never edited also have rawContent
 *   post:
 *     tags: [EDEN Notebook]
 *     summary: Add an entry. The same _id again returns the stored entry
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/EdenEntry"
 *     responses:
 *       201:
 *         description: The stored entry
 *       400:
 *         description: No title, or not a real date
 *   patch:
 *     tags: [EDEN Notebook]
 *     summary: Change the given fields of an entry
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/EdenEntry"
 *     responses:
 *       200:
 *         description: Changed
 *       404:
 *         description: Entry not found
 *   delete:
 *     tags: [EDEN Notebook]
 *     summary: Delete an entry
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               _id:
 *                 type: string
 *     responses:
 *       200:
 *         description: Deleted
 *       404:
 *         description: Entry not found
 */
router.get("/", edenEntriesController.listEntries);
router.post("/", edenEntriesController.createEntry);
router.patch("/", edenEntriesController.updateEntry);
router.delete("/", edenEntriesController.deleteEntry);

/**
 * @swagger
 * /api/eden/import:
 *   post:
 *     tags: [EDEN Notebook]
 *     summary: Store entries that were kept in a browser, with their own times
 *     description: A stored entry is replaced only by one with a newer updatedAt.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               entries:
 *                 type: array
 *                 maxItems: 100
 *                 items:
 *                   $ref: "#/components/schemas/EdenEntry"
 *     responses:
 *       200:
 *         description: importedCount, the number that was stored
 */
router.post("/import", edenEntriesController.importEntries);

module.exports = router;
