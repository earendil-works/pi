// A component file the runner's test runs (`test/component-runner.test.ts`): one case fails there when asked to.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { asked } from "./asked.node.ts";

describe("a suite", () => {
	it("draws (one)", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<p>drawn</p>);
		await page.screen.findByText("drawn");
	});
	it("fails when asked (one's)", async () => {
		assert.equal(await asked(), "no");
	});
});
