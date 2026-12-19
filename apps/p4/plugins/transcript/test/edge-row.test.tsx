// A gap's row (`rows/edge-row.tsx`, `GapRow`) on page stand-ins, drawn from the model's items as the transcript draws
// them (`sharedRows`): one run of missing entries is one row with one Retry; a row's effect that runs after a value or a
// page replaced its gap asks for nothing (Durable would load the gap it became, past that one's Retry), so the failure
// is the current gap's alone, told and reported once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/p4/v1";
import type { EntriesPage } from "@earendil-works/p4/v1/sessions";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { actionOverlap } from "../../../test/action-overlap.ts";
import { sharedRows } from "../committed-rows.ts";
import { ConversationModel, type FeedRef } from "../conversation-model.ts";
import { GapRow } from "../rows/edge-row.tsx";
import { TranscriptContext, type TranscriptShared } from "../transcript-context.ts";

const SESSION = "s1" as SessionId;

/** An entry of id `id`. */
const entry = (id: number) => ({
	id,
	conversationId: 1,
	kind: "pi.user",
	model: [{ role: "user", content: `m${id}`, timestamp: id }],
});

/** A value of entries `ids` after `before` (none: they start the conversation). */
const value = (before: number | undefined, ...ids: number[]) => ({
	conversation: { id: 1 },
	entries: ids.map(entry),
	...(before === undefined ? {} : { before }),
	docs: {},
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Entries `from` to `to`. */
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/**
 * A followed model whose first value is entry 1 and whose later values the test pushes; its `entries` answers with
 * `answer` (failing by default), its queries in `calls`.
 */
async function followed(answer: (call: number) => Promise<EntriesPage> = () => Promise.reject(new Error("offline"))) {
	let listener: ((value: unknown) => void) | undefined;
	const calls: unknown[] = [];
	const first = value(undefined, 1);
	const ref: FeedRef = {
		view: {
			value: first,
			watch: async () => ({
				value: first,
				start: (next) => {
					listener = (pushed) => void next({ kind: "value", value: pushed });
				},
				stop: async () => undefined,
			}),
		},
		entries: (query) => {
			calls.push(query);
			return answer(calls.length);
		},
		image: async () => new Uint8Array(),
	};
	const model = new ConversationModel(ref, (flush) => {
		flush();
		return () => {};
	});
	const stop = model.follow(actionOverlap);
	await settle();
	return { model, calls, stop, push: (next: unknown) => listener?.(next) };
}

/** The gap rows of `model`'s items, as the transcript draws them; `advance` runs once, after the first render. */
function GapRows({ model, advance }: { readonly model: ConversationModel; readonly advance?: () => void }) {
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const rows = sharedRows(model, items, undefined, SESSION, 2);
	useLayoutEffect(() => advance?.(), [advance]);
	return rows.flatMap((row) => (row.kind === "gap" ? [<GapRow key={row.key} gap={row.gap} />] : []));
}

/** How many lines reported a gap's failure, of those `console.error` wrote. */
function gapReports(reports: {
	readonly mock: { readonly calls: readonly { readonly arguments: unknown[] }[] };
}): number {
	return reports.mock.calls.filter((call) => String(call.arguments[0]).includes("a gap's entries")).length;
}

describe("a gap's row", () => {
	it("one run of missing entries is one row: one request, one Retry", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		const { model, calls, stop, push } = await followed();
		t.after(stop);
		// Two empty values, each past the newest entry.
		push(value(2));
		push(value(3));
		await settle();
		page.render(
			<TranscriptContext value={{ model } as unknown as TranscriptShared}>
				<GapRows model={model} />
			</TranscriptContext>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-gap=failed]")));
		await settle();
		assert.equal(document.querySelectorAll("[data-transcript-retry]").length, 1, "one Retry");
		assert.equal(calls.length, 1, "one request");
		assert.equal(gapReports(reports), 1, "one report");
	});

	it("asks nothing for a gap a value replaced between its render and its effects", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		const { model, calls, stop, push } = await followed();
		t.after(stop);
		push(value(202, 203));
		await settle();
		const stale = model.items().find((item) => item.kind === "gap");
		assert.ok(stale?.kind === "gap");
		// A wider value arrives after the rows rendered the gap, before their effects ran.
		let advanced = false;
		const advance = () => {
			if (advanced) return;
			advanced = true;
			push(value(152, ...range(153, 203)));
		};
		page.render(
			<TranscriptContext value={{ model } as unknown as TranscriptShared}>
				<GapRows model={model} advance={advance} />
			</TranscriptContext>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-gap=failed]")));
		await settle();
		assert.equal(model.gapFailed(stale), false, "no failure for the gap no longer shown");
		assert.equal(calls.length, 1, "one request, the current gap's");
		assert.equal(gapReports(reports), 1, "one report");
		assert.equal(document.querySelectorAll("[data-transcript-retry]").length, 1, "one Retry");
	});

	it("asks nothing for a gap a page replaced between its render and its effects", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		const first = Promise.withResolvers<EntriesPage>();
		const { model, calls, stop, push } = await followed((call) =>
			call === 1 ? first.promise : Promise.reject(new Error("offline")),
		);
		t.after(stop);
		push(value(202, ...range(203, 252)));
		await settle();
		const stale = model.items().find((item) => item.kind === "gap");
		assert.ok(stale?.kind === "gap");
		model.fillGap(stale, actionOverlap);
		await settle();
		// The first page (2 to 101) completes after the rows rendered the gap, before their effects ran.
		let advanced = false;
		const advance = () => {
			if (advanced) return;
			advanced = true;
			first.resolve({ items: range(2, 101).map(entry), more: true });
		};
		page.render(
			<TranscriptContext value={{ model } as unknown as TranscriptShared}>
				<GapRows model={model} advance={advance} />
			</TranscriptContext>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-gap=failed]")));
		await settle();
		assert.equal(model.gapFailed(stale), false, "no failure for the gap no longer shown");
		assert.equal(calls.length, 2, "the first page, then one request for the gap it became");
		assert.equal(gapReports(reports), 1, "one report");
		assert.equal(document.querySelectorAll("[data-transcript-retry]").length, 1, "one Retry");
	});
});
