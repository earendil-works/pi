// A component test file whose servers a module sets up and puts back (`test/component-tests.test.ts`).
// roam-test: server test/component-tests/set-up.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { ownFolders, restart, seen } from "./set-up.node.ts";

for (const which of ["first", "second"])
	it(`green finds its set-up as at the start (${which})`, async () => {
		const { port, env } = await seen();
		console.log(`set up on ${port}`);
		assert.deepEqual(env, ["for its servers", null]);
		assert.equal(await ownFolders(), false, "the device policy it started under");
		assert.deepEqual(await restart(), ["restart"]);
	});
