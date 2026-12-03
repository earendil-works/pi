// The page surface (`src/server.ts`, ERNDL-1199): the page, its scripts and assets load signed out, as p4's do, also as
// a document another site frames (Fetch Metadata: a frame of another site, which Chord never authenticates); the data
// still needs a sign-in (a route not marked public answers 401), and framing stays refused without a framer.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p3/v1";
import { type TestServer, testServer } from "@earendil-works/p3/v1/testing";
import { PROBE } from "./support.ts";

/** A browser's request headers for a document another site frames. */
const FRAMED = { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate", "sec-fetch-site": "cross-site" };

describe("the page surface", () => {
	let t: TestServer;
	let origin: string;

	before(async () => {
		t = await testServer({ plugins: [PROBE] }, context);
		origin = `http://127.0.0.1:${t.port}`;
	});

	after(async () => {
		await t?.close(context);
	});

	it("serves the page signed out, also to a frame of another site; its data still needs a sign-in", async () => {
		for (const headers of [{}, FRAMED]) {
			const page = await fetch(`${origin}/w/anywhere`, { headers });
			assert.equal(page.status, 200, JSON.stringify(headers));
			assert.match(await page.text(), /<div id="root">/u);
		}
		assert.equal((await fetch(`${origin}/_probe/principal`)).status, 401);
		assert.equal((await fetch(`${origin}/_probe/principal`, { headers: FRAMED })).status, 401);
	});

	it("still refuses to be framed without a framer", async () => {
		const page = await fetch(`${origin}/`, { headers: FRAMED });
		assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/u);
		assert.equal(page.headers.get("x-frame-options"), "DENY");
	});
});
