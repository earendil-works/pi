// The rows' live hooks (`transcript-context.ts`) on page stand-ins: `useLiveSlice` and `useLiveSelection` subscribe once
// to their slice at mount and keep that subscription while the store and the key stay, whatever renders them again (a
// new `subscribe` per render made React let go of the slice and subscribe again at every render).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { LiveStore, type SliceKey } from "../live-store.ts";
import { TranscriptContext, type TranscriptShared, useLiveSelection, useLiveSlice } from "../transcript-context.ts";

/** A row reading the run's state whole and the streaming answer's time; `pass` only renders it again. */
function Reader({ pass }: { readonly pass: number }) {
	const busy = useLiveSlice("busy");
	const at = useLiveSelection("answer", (answer) => answer?.timestamp);
	return <output data-reader={pass}>{`${busy} ${at}`}</output>;
}

describe("the rows' live hooks", () => {
	it("subscribe once while the store and the key stay, however often the row renders", async () => {
		const live = new LiveStore(() => () => {});
		const subscribed: SliceKey[] = [];
		const unsubscribed: SliceKey[] = [];
		const subscribe = live.subscribe.bind(live);
		live.subscribe = (key, listener) => {
			subscribed.push(key);
			const stop = subscribe(key, listener);
			return () => {
				unsubscribed.push(key);
				stop();
			};
		};
		const shared = {
			model: { live },
			session: ids.session("session"),
			conversation: ids.conversation("1"),
		} as unknown as TranscriptShared;
		const page = await pageStandIns({}, context);
		const view = (pass: number) => (
			<TranscriptContext value={shared}>
				<Reader pass={pass} />
			</TranscriptContext>
		);
		try {
			page.render(view(0));
			// Subscribed after the commit: the two hooks' slices, let go of and taken again by StrictMode's replayed mount.
			await waitFor(() => assert.deepEqual(subscribed, ["busy", "answer", "busy", "answer"]));
			assert.deepEqual(unsubscribed, ["busy", "answer"]);
			const atMount = subscribed.length;
			for (const pass of [1, 2, 3]) {
				page.render(view(pass));
				await waitFor(() => assert.ok(document.querySelector(`[data-reader="${pass}"]`) !== null));
			}
			// The passive effects of the last render have run.
			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(subscribed.length, atMount, "no subscription after the mount's");
			assert.deepEqual(unsubscribed, ["busy", "answer"], "none let go of after the mount");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
