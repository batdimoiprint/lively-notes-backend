let client;

// Loaded on first use, because the package is large and most requests never
// scrape.
function getApifyClient() {
    if (!client) {
        const { ApifyClient } = require('apify-client');
        client = new ApifyClient({ token: process.env.APIFY_PAT });
    }
    return client;
}

module.exports = { getApifyClient };
