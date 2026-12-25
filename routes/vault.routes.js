const express = require("express");
const vaultController = require("../controller/vault.controller.js");

const router = express.Router();

/**
 * @swagger
 * /api/vault/files:
 *   get:
 *     tags:
 *       - Vault
 *     summary: List the Markdown files in the memory vault
 *     responses:
 *       200:
 *         description: Files sorted by path
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   path:
 *                     type: string
 *                     example: "Lively-Notes/_index.md"
 *                   size:
 *                     type: integer
 *                   updatedAt:
 *                     type: string
 *                     format: date-time
 *       404:
 *         description: No vault is configured
 */
router.get("/files", vaultController.listFiles);

/**
 * @swagger
 * /api/vault/file:
 *   get:
 *     tags:
 *       - Vault
 *     summary: Read one Markdown file
 *     parameters:
 *       - in: query
 *         name: path
 *         required: true
 *         schema:
 *           type: string
 *         example: "Lively-Notes/_index.md"
 *     responses:
 *       200:
 *         description: The file's path, content, and update time
 *       400:
 *         description: Not a Markdown path inside the vault
 *       404:
 *         description: File not found
 */
router.get("/file", vaultController.readFile);

module.exports = router;
