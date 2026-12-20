const assert = require("node:assert/strict");
const originalMongoUri = process.env.MONGO_URI;
delete process.env.MONGO_URI;

const connectDB = require("../config/db");
const app = require("../server");
delete process.env.MONGO_URI;

async function run() {
    await assert.rejects(connectDB(), { code: "MONGO_URI_MISSING" });

    delete process.env.MONGO_URI;
    const server = app.listen(0);
    try {
        const response = await fetch(
            `http://127.0.0.1:${server.address().port}/api/payments/webhook`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}"
            }
        );
        assert.equal(response.status, 503);
        assert.match((await response.json()).message, /Set MONGO_URI/);
    } finally {
        await new Promise((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
        });
    }

    console.log("Database configuration tests passed");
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
