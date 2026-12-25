const vaultService = require("../service/vault.service.js");

async function listFiles(req, res, next) {
  try {
    res.status(200).json(await vaultService.listFiles());
  } catch (err) {
    next(err);
  }
}

async function readFile(req, res, next) {
  try {
    res.status(200).json(await vaultService.readFile(req.query.path));
  } catch (err) {
    next(err);
  }
}

module.exports = { listFiles, readFile };
