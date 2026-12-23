// The page's content mounted anew at each plugin apply's end (`src/api/v1/web/remount.ts`), in Chromium, with the
// hook contracts plugin's journal on the server: once per apply, at its end, never at its start, and once
// for each of two applies one after another; StrictMode's replayed mount counts as none. What a component reads comes
// back: a held thing shows ready at the first render after the remount (no loading, no hold or release sent, nothing
// lingering, the same reference), a page slot's draft, Chord's page state and the address stay; a component's own
// state starts over (by design). The apply is the client's own move of the host's reloads (Chord's `applying`) around
// work that applies nothing: the remount follows the reloads, not what changed. A replaced generation collected after
// the remount: `remount-swap.test.tsx`; in the full app with a real apply: `page-remount.test.ts`.

// roam-test: plugins test/plugins/hook-contracts

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { usePageState } from "@earendil-works/chord/react";
import type { IdOf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, plugin, usePageSlot, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { applying } from "./applying.ts";
import { Journal } from "./plugins/hook-contracts/contract.ts";

let team: WorkspaceId;
let journal: IdOf<typeof Journal>;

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
	const hold = useThing(Journal, team, journal, LIST);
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
	let page: ComponentPage;

	beforeEach(async () => {
		page = await componentPage({ builtIns: [] });
		team = page.team;
		journal = await page.make(Journal, { name: "Plans" });
		page.render(<Reader />);
		await waitFor(() => assert.equal(shown().dataset.rows, "1"));
		await page.loaded();
	});

	it("once per apply, at its end: none at its start, one for each of two applies in a row", async () => {
		assert.equal(seen.mounts.size, 1, "StrictMode's replayed mount is the same mount");
		await applying(page.host, async () => {
			// Let React commit what the start moved while the apply is still open.
			await page.loaded();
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
		const reference = store.peek(Journal.contract, paramsKey({ workspace: team, thing: journal }));
		assert.ok(reference !== undefined);
		const sent = page.frames.sent().length;
		seen.kinds = [];
		await applying(page.host, async () => {});
		await waitFor(() => assert.equal(seen.mounts.size, 2));
		await page.loaded();
		assert.deepEqual([...new Set(seen.kinds)], ["ready"], "every render after the apply ready");
		assert.deepEqual(
			page.frames
				.sent()
				.slice(sent)
				.filter((frame) => frame.kind === "hold" || frame.kind === "release"),
			[],
			"nothing held anew or let go",
		);
		assert.equal(store.peek(Journal.contract, paramsKey({ workspace: team, thing: journal })), reference);
		assert.equal(store.lingering, 0, "taken again in the remount's commit");
		assert.equal(shown().dataset.rows, "1");
		assert.deepEqual(page.errors, []);
	});

	it("keeps a page slot's draft, page state and the address; a component's own state starts over", async () => {
		navigate("/t/elsewhere");
		await waitFor(() => assert.match(location.href, /\/t\/elsewhere$/));
		const moves = page.moves.length;
		for (const set of ["draft", "kept", "own"])
			await page.user.click(document.querySelector<HTMLElement>(`[data-set="${set}"]`)!);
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
		assert.match(location.href, /\/t\/elsewhere$/, "the address stays");
		assert.equal(page.moves.length, moves, "the remount moved nothing");
		assert.deepEqual(page.errors, []);
	});
});
