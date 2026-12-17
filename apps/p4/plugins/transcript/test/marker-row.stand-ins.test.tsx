// A reset with a user message draws its note once, under a handoff marker; a reset with no message has no note.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { conversationId } from "@earendil-works/p4/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import { RowCache } from "../row-cache.ts";
import { RowView } from "../rows/row-view.tsx";
import { CallCache, committedRows } from "../rows.ts";

const RESET: EntryRecord = { kind: "pi.reset", id: ids.entry(1), conversationId: conversationId(ROOT_CONVERSATION) };

/** Draws the single row the transcript makes from a reset entry. */
function drawReset(page: PageStandIns, entry: EntryRecord): void {
	const [, ...rows] = committedRows(
		[{ kind: "entry", entry }],
		new RowCache(),
		new CallCache(),
		new Set(),
		{ of: () => false, nested: () => [] },
		2,
	);
	assert.equal(rows.length, 1);
	page.render(<RowView row={rows[0]!} />);
}

describe("a context marker", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns({}, context);
	});
	afterEach(() => page?.close(context));

	it("shows the handoff's text once, as written", async () => {
		const text = "Goal: fix the build.\n\nNext: check `<config>` & rerun it.";
		drawReset(page, { ...RESET, model: [{ role: "user", timestamp: 1, content: text }] });
		const label = await page.screen.findByText("Context handed off");
		assert.equal(label.closest("[data-transcript-marker]")?.getAttribute("data-transcript-marker"), "handoff");
		assert.deepEqual(
			[...document.querySelectorAll("[data-transcript-handoff-text]")].map((note) => note.textContent),
			[text],
		);
	});

	it("shows only the marker for a reset without a note", async () => {
		drawReset(page, RESET);
		const label = await page.screen.findByText("New context");
		assert.equal(label.closest("[data-transcript-marker]")?.getAttribute("data-transcript-marker"), "reset");
		assert.equal(document.querySelectorAll("[data-transcript-handoff-text]").length, 0);
	});
});
