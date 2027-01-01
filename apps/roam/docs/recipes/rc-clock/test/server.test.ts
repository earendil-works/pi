// The clock's page on a real server (`testServer`), asked as a browser asks before anyone signed in: the page names the
// manifest, whose identity, start and scope are the page's own address, outside that of Pi's own app on Android (`/pwa/`);
// its icon loads at the size it says; the same page under that prefix, where Pi's app there shows it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CLOCK_PATH } from "../plugin.ts";

let t: TestServer;
before(async () => {
	t = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);
});
after(() => t.close(context));

const get = (path: string) => fetch(`http://127.0.0.1:${t.port}${path}`);

it("names a manifest whose app lives at the plugin's own address", async () => {
	const html = await (await get(CLOCK_PATH)).text();
	assert.ok(html.includes(`<link rel="manifest" href="${CLOCK_PATH}manifest.webmanifest">`));
	const response = await get(`${CLOCK_PATH}manifest.webmanifest`);
	assert.equal(response.headers.get("content-type"), "application/manifest+json");
	const { id, start_url, scope } = await response.json();
	assert.deepEqual([id, start_url, scope], ["/x/acme.clock/app/", "/x/acme.clock/app/", "/x/acme.clock/app/"]);
});

it("serves an icon of the size the manifest says", async () => {
	const { icons } = await (await get(`${CLOCK_PATH}manifest.webmanifest`)).json();
	const png = Buffer.from(await (await get(icons[0].src)).arrayBuffer());
	assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icons[0].sizes);
});

it("is shown in Pi's own app too", async () => {
	assert.equal((await get(`/pwa${CLOCK_PATH}`)).status, 200);
});
