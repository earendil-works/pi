// A component test file whose servers a module sets up and doesn't put back (`test/component-tests.test.ts`).
// roam-test: server test/component-tests/set-up-once.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { seen } from "./set-up.node.ts";

for (const which of ["first", "second"])
	it(`green has a server set up for it alone (${which})`, async () => {
		const { port, env } = await seen();
		console.log(`alone on ${port}`);
		assert.deepEqual(env, [null, "yes"]);
	});
