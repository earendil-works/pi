// An answer's thinking as a row of its own (`rows/thought-row.tsx`) on page stand-ins, drawn by `RowView`: the row it
// reports shown (`ShownTracker.watch`) is the element on the page, also after the reader's detail level opened it (3 to
// 4), never the one that level replaced.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { RowView } from "../rows/row-view.tsx";
import type { Row } from "../rows.ts";
import { TranscriptContext, type TranscriptShared } from "../transcript-context.ts";

/** An answer of only thinking. */
const ENTRY = {
	id: 2,
	conversationId: 1,
	kind: "pi.assistant",
	createdAt: 2,
	model: [{ role: "assistant", timestamp: 2, content: [{ type: "thinking", thinking: "Considering it." }] }],
} as unknown as EntryRecord;

/** The thought row at detail 3 (closed) or 4 (open): the same key, a new row object. */
const row = (open: boolean) => ({ kind: "thought", key: "th:2", entry: ENTRY, open, answeredAt: 2 as EpochMs }) as Row;

describe("a thought row", () => {
	// Page audit round 2 (transcript-b P1): the inner key gave the row a new element, its watch stayed on the old one,
	// so an only-thinking newest answer was never reported shown and the session stayed unread.
	it("watches the element on the page after another detail level opened it", async () => {
		const watched: Element[] = [];
		const shown = {
			watch: (element: Element) => {
				watched.push(element);
				return () => watched.splice(watched.indexOf(element), 1);
			},
		};
		const shared = { shown } as unknown as TranscriptShared;
		const page = await pageStandIns({}, context);
		const nativeAbort = globalThis.AbortController;
		globalThis.AbortController = window.AbortController;
		try {
			const draw = (open: boolean) => (
				<TranscriptContext value={shared}>
					<RowView row={row(open)} />
				</TranscriptContext>
			);
			page.render(draw(false));
			await waitFor(() => assert.equal(watched.length, 1));
			const before = watched[0];
			page.render(draw(true));
			// The row opened: a new element (Base UI's open panel), whichever component made it.
			await waitFor(() =>
				assert.ok(document.querySelector("[data-transcript-thought-row]") !== null && !before?.isConnected),
			);
			assert.equal(watched.length, 1, "one element watched");
			assert.ok(watched[0]?.isConnected === true, "the one on the page");
		} finally {
			await page.close(context);
			globalThis.AbortController = nativeAbort;
		}
	});
});
