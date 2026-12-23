// A page test whose first case fails with its page still open to code of its own: the second never gets its server
// (`test/kept-servers.test.ts` runs this file and reads the ports it prints).

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

let page: OpenedPage | undefined;

afterEach(() => page?.close(context));

for (const [name, passes] of [
	["passes", true],
	["is skipped", "skipped"],
	["passes too", true],
	["fails", false],
	["runs after it", true],
] as const)
	it(name, { skip: passes === "skipped" }, async () => {
		page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
		console.log(`port ${page.server.port}`);
		assert.ok(passes);
	});
