// Queued inputs' rows (`rows/live-rows.tsx`, `QueuedRow`) on page stand-ins, counting renders: each row selects its own
// input and whether it shares the next one's note, so the last of 20 queued inputs taken back renders only the one
// before it (its note now its own) and itself (drawing nothing), never the 18 others.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { LiveStore } from "../live-store.ts";
import { QueuedRow } from "../rows/live-rows.tsx";
import { TranscriptContext, type TranscriptShared } from "../transcript-context.ts";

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

/** 20 follow-ups queued by one sender (plain inputs: Durable's own). */
const QUEUED = Array.from({ length: 20 }, (_, id) => ({ id, mode: "followUp" as const, content: `queued ${id}` }));

/** The page's person, shown: the rows read it too, so they have it once it shows. */
function Me() {
	return <output data-me="">{useMe()?.kind ?? ""}</output>;
}

describe("queued inputs' rows", () => {
	it("the last one taken back renders only the one before it", async () => {
		const { live, flush } = liveStore();
		live.set({ "pi.inbox": { items: QUEUED } });
		flush();
		// The rows read the shared parts' live store and where the transcript shows; no Send, so no actions.
		const shared = {
			model: { live },
			session: ids.session("session"),
			conversation: ids.conversation("1"),
		} as unknown as TranscriptShared;
		const page = await pageStandIns({}, context);
		try {
			page.render(
				<TranscriptContext value={shared}>
					{QUEUED.map(({ id }) => (
						<QueuedRow key={id} item={id} />
					))}
					<Me />
				</TranscriptContext>,
			);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-user]").length, 20));
			await waitFor(() => assert.equal(document.querySelector("[data-me]")?.textContent, "person"));
			page.rendered("QueuedRow");
			live.set({ "pi.inbox": { items: QUEUED.slice(0, -1) } });
			flush();
			await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-user]").length, 19));
			// The one taken back draws nothing now (the transcript's tail drops its row); the one before it has its note.
			assert.deepEqual(
				[...page.rendered("QueuedRow")].sort(),
				["18", "19"],
				"the one before it and the one taken back alone",
			);
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
