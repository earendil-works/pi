// The MCP loopback probe (plugins/mcp/probe.ts): closing it while a browser keeps an unused connection open.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createConnection } from "node:net";
import { test } from "node:test";
import { LoopbackProbe } from "../../plugins/mcp/probe.ts";

const ORIGIN = "https://brain.example";

// Same cause as #11311 in the MCP callback server.
test("closes while the browser keeps an unused connection open", async () => {
	const probe = new LoopbackProbe();
	const url = new URL(await probe.url(ORIGIN));
	const spare = createConnection({ host: url.hostname, port: Number(url.port) });
	try {
		await once(spare, "connect");
		assert.equal((await fetch(url, { headers: { origin: ORIGIN } })).status, 204);
		const closed = probe.close().then(() => "closed");
		const timeout = new Promise((resolve) => setTimeout(() => resolve("timed out"), 2000));
		assert.equal(await Promise.race([closed, timeout]), "closed");
	} finally {
		spare.destroy();
	}
});
