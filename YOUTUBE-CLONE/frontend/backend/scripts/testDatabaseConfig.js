const assert = require("node:assert/strict");
const connectDB = require("../config/db");

const originalMongoUri = process.env.MONGO_URI;
delete process.env.MONGO_URI;

async function run() {
    await assert.rejects(connectDB(), { code: "MONGO_URI_MISSING" });
    console.log("Database configuration test passed");
}

run()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => {
        if (originalMongoUri === undefined) {
            delete process.env.MONGO_URI;
        } else {
            process.env.MONGO_URI = originalMongoUri;
        }
    });
