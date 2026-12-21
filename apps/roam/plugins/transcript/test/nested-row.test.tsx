// A running script's calls as rows of their own (`rows/nested-row.tsx`, `LiveNestedRow`) on page stand-ins: each row
// reads its own nested slot, so one of 20 calls publishing output renders its row alone, never its 19 siblings.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { LiveStore } from "../live-store.ts";
import { LiveNestedRow } from "../rows/nested-row.tsx";
import { TranscriptContext, type TranscriptShared, useLiveSelection } from "../transcript-context.ts";

/** A live store flushed by the test, not by frames. */
function liveStore(): { readonly live: LiveStore; readonly flush: () => void } {
	let frame: (() => void) | undefined;
	const live = new LiveStore((flush) => {
		frame = flush;
		return () => {
			frame = undefined;
		};
	});
	return {
		live,
		flush: () => {
			const run = frame;
			frame = undefined;
			run?.();
		},
	};
}

/** Script `script`'s 20 running calls, as `pi.live` publishes them. */
const SLOTS = Array.from({ length: 20 }, (_, at) => ({
	parentCallId: "script",
	callId: `script/c${at}`,
	name: `tool${at}`,
	arguments: {},
	output: "",
	status: "running",
}));

/** The first call's output, shown: the change has reached the page once it shows. */
function FirstOutput() {
	const output = useLiveSelection("nested:script", (slots) => slots?.[0]?.output);
	return <output data-first="">{output}</output>;
}

describe("a running script's calls as rows", () => {
	it("one call's output renders its row alone", async () => {
		const { live, flush } = liveStore();
		live.set({ "pi.live": { nestedTools: SLOTS } });
		flush();
		// The rows read only the shared parts' live store and session.
		const shared = { model: { live }, session: ids.session("session") } as unknown as TranscriptShared;
		const page = await pageStandIns({}, context);
		try {
			page.render(
				<TranscriptContext value={shared}>
					{SLOTS.map((slot) => (
						<LiveNestedRow key={slot.callId} parent="script" toolCall={slot.callId} />
					))}
					<FirstOutput />
				</TranscriptContext>,
			);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-shown]").length, 20));
			page.rendered("LiveNestedRow");
			page.rendered("NestedCard");
			live.set({
				"pi.live": { nestedTools: SLOTS.map((slot, at) => (at === 0 ? { ...slot, output: "new output" } : slot)) },
			});
			flush();
			await waitFor(() => assert.equal(document.querySelector("[data-first]")?.textContent, "new output"));
			assert.deepEqual(page.rendered("LiveNestedRow"), ["script/c0"], "its own row alone");
			assert.ok(page.rendered("NestedCard").length <= 1, "its own card at most");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
