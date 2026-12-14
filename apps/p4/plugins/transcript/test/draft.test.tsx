// A person's draft (`draft.ts`) on page stand-ins: its words in the transcript's stored page slot `draft` and the rest
// (failure, refused sends put back, send count) in the slot `drafts` beside it, by person and draft key, so a reload of
// the plugin (a new declaration of the slots) finds them; the words stored per person and device and read back at the
// first render once the person is known (a chip's JSON subject as it was), a stored draft the chips' schema refuses
// dropped, an upload's chip not read back, an emptied draft's record removed; the composer's "not saved" from the
// slot's answer; the words outlasting every layout when storage is full (`evict: "last"`); a refused send comes back
// before what was written since, in the order sent.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { plugin, type SlotValue, slotOf } from "@earendil-works/p4/v1/web";
import type { MentionChip } from "@earendil-works/p4/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useSyncExternalStore } from "react";
import { anna, Known, openedAsAnna, storageNow, withFullStorage } from "../../../test/slot-pages.tsx";
import type { Message } from "../chips.tsx";
import { type DraftStore, useDraftStore } from "../draft.ts";

/** The draft's part in the slots, as `draft.ts` names it. */
const PART = `${anna}:notes`;

/** Anna's record of the draft's words, as the base names it. */
const RECORD = `pi.page-slot:${anna}:pi.transcript.draft:${PART}`;

/** A stored record of draft words `value`, last used at `lastUse`, as the slot writes it. */
const record = (value: unknown, lastUse = 1) => JSON.stringify({ version: 1, lastUse, value, evict: "last" });

/** The slots as a reload of the plugin declares them again. */
const Words = plugin("pi.transcript").pageSlot<Message>("draft", {
	initial: [],
	stored: { version: 1, parse: (value) => value as Message, evict: "last" },
});
const Drafts = plugin("pi.transcript").pageSlot<SlotValue>("drafts", { initial: undefined });

/** The store the probe rendered, and what it showed last. */
let store: DraftStore | undefined;

/** Renders Anna's draft `notes` once the page knows her, keeping its store. */
function Probe() {
	return (
		<Known>
			<Shown />
		</Known>
	);
}

/** Anna's draft `notes`: its words. */
function Shown() {
	const drafts = useDraftStore(anna, "notes");
	store = drafts;
	const { value } = useSyncExternalStore(drafts.subscribe, drafts.read);
	return (
		<output data-draft="">{value.map((segment) => (typeof segment === "string" ? segment : "")).join("")}</output>
	);
}

describe("a draft", () => {
	let page: PageStandIns | undefined;

	beforeEach(() => {
		store = undefined;
	});

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("keeps its words and state in page slots, where a new declaration of them finds them", async () => {
		page = await openedAsAnna();
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		const drafts = store!;
		drafts.edit(["first"]);
		const one = drafts.sent();
		drafts.edit(["second"]);
		const two = drafts.sent();
		drafts.edit(["later"]);
		// Answered out of order: each comes back where it was sent, before what was written since.
		drafts.refused(["second"] satisfies Message, "full", two);
		drafts.refused(["first"] satisfies Message, "full", one);
		await waitFor(() => assert.equal(page!.screen.getByText(/later/).textContent, "first\nsecond\nlater"));
		const words = slotOf(page.host, Words, PART).read();
		assert.deepEqual(words, ["first", "\n", "second", "\n", "later"]);
		const state = slotOf(page.host, Drafts, PART).read() as {
			readonly failure: string;
			readonly sends: number;
			readonly restored: readonly unknown[];
		};
		assert.equal(state.failure, "full");
		assert.equal(state.sends, 2);
		assert.equal(state.restored.length, 2);
		assert.deepEqual(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value, words, "the words stored");
		assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.evict, "last", "given up last");
		assert.deepEqual(page.errors, []);
	});

	it("reads its stored words at its first render, and drops a stored draft the chips' schema refuses", async () => {
		page = await openedAsAnna({ [RECORD]: record(["kept"]) });
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		assert.deepEqual(store!.read().value, ["kept"]);
		await page.close(context);
		store = undefined;
		page = await openedAsAnna({ [RECORD]: record([{ kind: "unknown" }]) });
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		assert.deepEqual(store!.read().value, []);
		assert.deepEqual(page.errors, []);
	});

	it("reads no upload chip back: a page load ended its upload", async () => {
		page = await openedAsAnna();
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		store!.edit(["see ", { kind: "upload", id: "u1", label: "photo.png" }, " here"]);
		await waitFor(() => assert.ok(localStorage.getItem(RECORD) !== null));
		const kept = storageNow();
		await page.close(context);
		store = undefined;
		page = await openedAsAnna(kept);
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		assert.deepEqual(store!.read().value, ["see ", " here"], "the upload's chip left out");
		assert.deepEqual(page.errors, []);
	});

	it("removes an emptied draft's record", async () => {
		page = await openedAsAnna({ [RECORD]: record(["kept"]) });
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		store!.sent();
		assert.equal(localStorage.getItem(RECORD), null, "the emptied draft's record removed");
		assert.deepEqual(store!.read().value, []);
		assert.deepEqual(page.errors, []);
	});

	it("says it isn't saved while storage can't keep it, and no longer once it can", async () => {
		page = await openedAsAnna();
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		const { thrown } = await withFullStorage(async () => {
			store!.edit(["words"]);
			assert.equal(store!.read().unsaved, true, "not saved while storage is full");
		});
		assert.equal(thrown.length, 0);
		store!.edit(["words", " more"]);
		assert.equal(store!.read().unsaved, false);
		assert.deepEqual(page.errors, []);
	});

	it("outlasts every layout when storage is full: the layouts go, an older draft stays", async () => {
		// Another draft, older than the layout, and a layout taking half the page's storage (jsdom's: 5,000,000 units).
		const other = `pi.page-slot:${anna}:pi.transcript.draft:${anna}:other`;
		const layout = `pi.page-slot:${anna}:pi.coding.area:s1`;
		page = await openedAsAnna({
			[other]: record(["older words"], 1),
			[layout]: JSON.stringify({ version: 1, lastUse: 5, value: "x".repeat(2_400_000) }),
		});
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		// A paste that fits only once the layout went.
		store!.edit(["y".repeat(2_600_000)]);
		assert.equal(store!.read().unsaved, false, "the paste saved once the layout went");
		assert.equal(localStorage.getItem(layout), null, "the layout given up");
		assert.notEqual(localStorage.getItem(other), null, "the older draft kept");
		assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value?.[0]?.length, 2_600_000);
		assert.deepEqual(page.errors, []);
	});

	// Page audit round 2 (transcript-a P6): two sends whose uploads failed came back as messages taken back, each before
	// the others (the later send first) and each taking the focus as the transcript's Edit does.
	it("puts sends that couldn't go back in the order sent, with no failure and no focus request", async () => {
		page = await openedAsAnna();
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		const drafts = store!;
		let focused = 0;
		const stop = drafts.onTakenBack(() => focused++);
		drafts.edit(["first"]);
		const one = drafts.sent();
		drafts.edit(["second"]);
		const two = drafts.sent();
		drafts.edit(["later"]);
		drafts.returned(["second"] satisfies Message, two);
		drafts.returned(["first"] satisfies Message, one);
		await waitFor(() => assert.equal(page!.screen.getByText(/later/).textContent, "first\nsecond\nlater"));
		assert.equal(drafts.read().failure, undefined);
		assert.equal(focused, 0);
		stop();
		assert.deepEqual(page.errors, []);
	});

	it("keeps a mention chip with a nested subject as it was, through storage", async () => {
		page = await openedAsAnna();
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		const chip: MentionChip = {
			kind: "mention",
			id: "c1",
			label: "notes.md",
			type: "pi.files.file" as MentionTypeName,
			subject: { machine: "m1", path: "/code/notes.md", lines: [3, 20], from: null, whole: false },
		};
		const value: Message = ["see ", chip];
		store!.edit(value);
		const kept = storageNow();
		await page.close(context);
		store = undefined;
		page = await openedAsAnna(kept);
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		assert.deepEqual(store!.read().value, value);
		assert.deepEqual(page.errors, []);
	});
});
