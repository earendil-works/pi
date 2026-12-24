// A test plugin that keeps state in its server's memory has a server for each case (`test/component-tests.test.ts`).
// roam-test: plugins test/plugins/base-probe
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Counter } from "../plugins/base-probe/contract.ts";

for (const name of ["green one", "green two"])
	it(name, async () => {
		const page = await componentPage({ builtIns: [] });
		const counter = await page.host.get(Counter, { id: "x" }, context);
		assert.equal(counter.made.value, 1);
		counter.release();
	});
