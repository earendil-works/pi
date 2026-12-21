// The page's content mounted anew at each plugin apply's end (`src/api/v1/web/remount.ts`), on page stand-ins (which
// mount their content as the page's entry mounts its root): once per apply, at its end, never at its start, and once
// for each of two applies one after another; StrictMode's replayed mount counts as none. What a component reads comes
// back: a held thing shows ready at the first render after the remount (no loading, no hold or release sent, nothing
// lingering, the same reference), a page slot's draft, Chord's page state and the address stay; a component's own
// state starts over (by design). The apply is the client's own move of the host's reloads (Chord's `applying`) around
// work that applies nothing: the remount follows the reloads, not what changed. A replaced generation collected after
// the remount: `remount-swap.test.tsx`; on a real page with a real apply: `page-remount.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { usePageState } from "@earendil-works/chord/react";
import { applying } from "@earendil-works/chord/surfaces";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	EpochMs,
	editor,
	epochNow,
	type ListHandle,
	listOf,
	method,
	obj,
	ordered,
	participant,
	type Static,
	str,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate, plugin, usePageSlot, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";

const pi = ids.workspace("pi") as WorkspaceId;
/** An entry of a journal: its id, its text, when it was written (unique in its journal). */
const Entry = obj({ entry: str(), text: str(), writtenAt: EpochMs });

/** An entry of a journal (see `Entry`). */
type Entry = Static<typeof Entry>;

/** A thing kind with a list a reader follows (`list`, loaded by `more`): Read gives it, Write adds an entry. */
const Journal = plugin("test-remount").thing("journal", {
	version: 1,
	make: { atLeast: editor },
	state: { order: str(), list: listOf(Entry) },
	methods: { more: method(), add: method(obj({ text: str() })) },
	ticks: {
		read: {
			label: { namespace: "test", key: "read", params: [] },
			gives: ["order", "list", "more"],
			atLeast: viewer,
		},
		write: { label: { namespace: "test", key: "write", params: [] }, gives: ["read", "add"], atLeast: participant },
	},
});

const journal = ids.thing("plans", Journal);

/** The journal's entries, the newest first. */
const EntryOrder = ordered(Entry, { key: ["entry"], order: ["writtenAt", "entry"], direction: "desc" });

/** What the reader reads of the journal: its list. */
const LIST = ["list"] as const;

/** A draft kept in a page slot. */
const DRAFT = plugin("test-remount").pageSlot<string>("draft", { initial: "" });

/** Each mount of `Reader`, by its own state object (StrictMode's replayed mount keeps it), and its holds' kinds. */
const seen = { mounts: new Set<object>(), kinds: [] as string[] };

/**
 * The journal held reading its list, a draft in a page slot, a count in Chord's page state and one in the component's
 * own state, each settable by a button.
 */
function Reader() {
	const [mount] = useState(() => ({}));
	useEffect(() => {
		seen.mounts.add(mount);
	}, [mount]);
	const hold = useThing(Journal, pi, journal, LIST);
	seen.kinds.push(hold.kind);
	const [draft, setDraft] = usePageSlot(DRAFT);
	const [kept, setKept] = usePageState("test-remount.kept", 0);
	const [own, setOwn] = useState(0);
	return (
		<section
			data-kind={hold.kind}
			data-rows={hold.kind === "ready" ? hold.held.data.list.rows.length : ""}
			data-draft={draft}
			data-kept={kept}
			data-own={own}
		>
			<button type="button" data-set="draft" onClick={() => setDraft("half a note")} />
			<button type="button" data-set="kept" onClick={() => setKept(kept + 1)} />
			<button type="button" data-set="own" onClick={() => setOwn(own + 1)} />
		</section>
	);
}

/** The reader's section. */
function shown(): HTMLElement {
	return document.querySelector("section")!;
}

describe("the page mounted anew at a plugin apply's end", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		seen.mounts.clear();
		seen.kinds = [];
		const entries = standInRows("entries", EntryOrder, [
			{ entry: "e1", text: "one", writtenAt: epochNow() as EpochMs },
		]);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: journal, kind: Journal.name, name: "Plans", ticks: ["read", "write"] }],
				},
				serve: [
					entries,
					standIn(Journal, ({ self, answer }) => {
						let loaded: ListHandle<Entry> | undefined;
						return {
							order: () => constant("newest"),
							list: () => {
								loaded = entries.list(self, "list", { first: 50 });
								return loaded.value;
							},
							more: (ctx) => loaded!.more(ctx),
							add: (args, ctx) => answer("add", args, ctx),
						};
					}),
				],
			},
			context,
		);
		page.render(<Reader />);
		await waitFor(() => assert.equal(shown().dataset.rows, "1"));
	});

	afterEach(() => page.close(context));

	it("once per apply, at its end: none at its start, one for each of two applies in a row", async () => {
		assert.equal(seen.mounts.size, 1, "StrictMode's replayed mount is the same mount");
		await applying(page.host, async () => {
			// A few turns into the apply: React rendered whatever its start moved.
			for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve));
			assert.equal(seen.mounts.size, 1, "nothing mounted anew at the start");
		});
		await waitFor(() => assert.equal(seen.mounts.size, 2, "mounted anew at the end"));
		await applying(page.host, async () => {});
		await waitFor(() => assert.equal(seen.mounts.size, 3));
		await applying(page.host, async () => {});
		await waitFor(() => assert.equal(seen.mounts.size, 4, "once per apply"));
		assert.deepEqual(page.errors, []);
	});

	it("shows a held thing ready at once: no loading, no hold or release sent, nothing lingering, the same reference", async () => {
		const store = heldStoreOf(page.host);
		const reference = store.peek(Journal.contract, paramsKey({ workspace: pi, thing: journal }));
		assert.ok(reference !== undefined);
		const sent = page.frames.sent().length;
		seen.kinds = [];
		await applying(page.host, async () => {});
		await waitFor(() => assert.equal(seen.mounts.size, 2));
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual([...new Set(seen.kinds)], ["ready"], "every render after the apply ready");
		assert.deepEqual(
			page.frames
				.sent()
				.slice(sent)
				.filter((frame) => frame.kind === "hold" || frame.kind === "release"),
			[],
			"nothing held anew or let go",
		);
		assert.equal(store.peek(Journal.contract, paramsKey({ workspace: pi, thing: journal })), reference);
		assert.equal(store.lingering, 0, "taken again in the remount's commit");
		assert.equal(shown().dataset.rows, "1");
		assert.deepEqual(page.errors, []);
	});

	it("keeps a page slot's draft, page state and the address; a component's own state starts over", async () => {
		navigate("/t/elsewhere");
		await waitFor(() => assert.match(page.history.url, /\/t\/elsewhere$/));
		const moves = page.log.moves.length;
		for (const set of ["draft", "kept", "own"]) await page.user.click(document.querySelector(`[data-set="${set}"]`)!);
		await waitFor(() =>
			assert.deepEqual(
				{ ...shown().dataset },
				{ kind: "ready", rows: "1", draft: "half a note", kept: "1", own: "1" },
			),
		);
		await applying(page.host, async () => {});
		await waitFor(() => assert.equal(seen.mounts.size, 2));
		assert.deepEqual(
			{ ...shown().dataset },
			{ kind: "ready", rows: "1", draft: "half a note", kept: "1", own: "0" },
			"data back, the component's own state anew",
		);
		assert.match(page.history.url, /\/t\/elsewhere$/, "the address stays");
		assert.equal(page.log.moves.length, moves, "the remount moved nothing");
		assert.deepEqual(page.errors, []);
	});
});
