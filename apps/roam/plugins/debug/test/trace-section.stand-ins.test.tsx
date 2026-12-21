// A trace row's disclosure fetches its entry only on demand; hiding it takes the JSON away. A prompt change reads as
// one sentence over the sections set and removed.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { Debug } from "../loads.ts";
import { stepOf } from "../steps.ts";
import { TraceSection } from "../trace-section.tsx";
import { CONVERSATION } from "./entries.ts";

it("Show entry loads the selected call's JSON, Hide entry closes it", async (t) => {
	const page = await pageStandIns({}, context);
	t.after(() => page.close(context));
	let asked = false;
	const debug: Pick<Debug, "steps" | "entry"> = {
		steps: async () => ({ steps: CONVERSATION.slice(-2).map(stepOf), more: false }),
		entry: async ({ entry }) => {
			asked = true;
			return { entry };
		},
	};
	// SAFETY: TraceSection calls only the two methods checked above; page stand-ins need no live SessionDebug.
	page.render(<TraceSection conversation={ids.conversation("1")} debug={debug as Debug} live={false} tick={0} />);
	await page.user.click(await page.screen.findByRole("button", { name: /claude/ }));
	const show = page.screen.getByRole("button", { name: "Show entry", expanded: false });
	assert.equal(asked, false);
	await page.user.click(show);
	await page.screen.findByText(/"entry": 9/);
	await page.user.click(page.screen.getByRole("button", { name: "Hide entry", expanded: true }));
	assert.ok(page.screen.queryByText(/"entry": 9/) === null);
	assert.deepEqual(page.errors, []);
});

it("says a prompt change in one line: the sections set, then the ones removed", async (t) => {
	const page = await pageStandIns({}, context);
	t.after(() => page.close(context));
	const debug: Pick<Debug, "steps" | "entry"> = {
		// Up to the answer after the change: its run is the newest, the one shown open.
		steps: async () => ({ steps: CONVERSATION.slice(1, 6).map(stepOf), more: false }),
		entry: async ({ entry }) => ({ entry }),
	};
	// SAFETY: TraceSection calls only the two methods checked above; page stand-ins need no live SessionDebug.
	page.render(<TraceSection conversation={ids.conversation("1")} debug={debug as Debug} live={false} tick={0} />);
	await page.screen.findByText("Prompt changed: set machine; removed gone");
	assert.deepEqual(page.errors, []);
});
