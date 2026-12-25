// Stores EDEN notebook entries from a JSON file, for example the ones that used
// to be part of the frontend's code. Entries that are already stored stay,
// unless the file has a newer version.
//
//   node --env-file=.env.review scripts/import-eden.js entries.json       local review copy
//   AWS_PROFILE=<profile> node scripts/import-eden.js entries.json        live table
const fs = require("fs");
const { readImportedEntry } = require("../controller/edenEntries.controller.js");
const edenEntriesRepository = require("../repositories/edenEntries.repository.js");

// A profile exported in the shell would beat the local database's fake key.
if (process.env.AWS_ENDPOINT_URL_DYNAMODB) delete process.env.AWS_PROFILE;

async function main() {
  const entries = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).map(({ id, ...entry }) =>
    readImportedEntry({ _id: id, ...entry })
  );
  const imported = await edenEntriesRepository.importAll(entries);
  console.log(`${imported} of ${entries.length} entries stored`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
