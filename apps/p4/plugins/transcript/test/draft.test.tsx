// A person's draft (`draft.ts`) on page stand-ins: its data in the transcript's page slot, by person and draft key, so
// a reload of the plugin (a new declaration of the slot) finds the words, the refused sends put back and the send
// count; written to localStorage under the plugin's own key and read back at the first read (a chip's JSON subject as
// it was), a stored draft the chips' schema refuses dropped; a refused send comes back before what was written since, in the order sent.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { plugin, type SlotValue, slotOf } from "@earendil-works/p4/v1/web";
import type { MentionChip } from "@earendil-works/p4/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useSyncExternalStore } from "react";
import type { Message } from "../chips.tsx";
import { type DraftStore, useDraftStore } from "../draft.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The draft's key in the slot and in localStorage, as `draft.ts` names it. */
const KEY = `pi.transcript.composer:${anna}:notes`;

/** The slot as a reload of the plugin declares it again. */
const Drafts = plugin("pi.transcript").pageSlot<SlotValue>("drafts", { initial: undefined });

/** The store the probe rendered, and what it showed last. */
let store: DraftStore | undefined;

/** Renders Anna's draft `notes`, keeping its store. */
function Probe() {
	const drafts = useDraftStore(anna, "notes");
	store = drafts;
	const { value } = useSyncExternalStore(drafts.subscribe, drafts.read);
	return <output data-draft="">{value.join("")}</output>;
}

/** A page stand-in as Anna, its storage seeded with `storage`. */
function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: anna, name: "Anna" },
			storage,
		},
		context,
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

	it("keeps its data in the page slot, where a new declaration of it finds it", async () => {
		page = await opened();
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
		const kept = slotOf(page.host, Drafts, KEY).read() as {
			readonly value: Message;
			readonly failure: string;
			readonly sends: number;
			readonly restored: readonly unknown[];
		};
		assert.deepEqual(kept.value, ["first", "\n", "second", "\n", "later"]);
		assert.equal(kept.failure, "full");
		assert.equal(kept.sends, 2);
		assert.equal(kept.restored.length, 2);
		assert.deepEqual(JSON.parse(window.localStorage.getItem(KEY) ?? "null"), kept.value);
		assert.deepEqual(page.errors, []);
	});

	it("reads its stored words at its first read, and drops a stored draft the chips' schema refuses", async () => {
		page = await opened({ [KEY]: JSON.stringify(["kept"]) });
		page.render(<Probe />);
		await page.screen.findByText("kept");
		await page.close(context);
		store = undefined;
		page = await opened({ [KEY]: JSON.stringify([{ kind: "unknown" }]) });
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		assert.deepEqual(store!.read().value, []);
		assert.deepEqual(page.errors, []);
	});

	// Page audit round 2 (transcript-a P6): two sends whose uploads failed came back as messages taken back, each before
	// the others (the later send first) and each taking the focus as the transcript's Edit does.
	it("puts sends that couldn't go back in the order sent, with no failure and no focus request", async () => {
		page = await opened();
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
		page = await opened();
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
		await page.close(context);
		store = undefined;
		page = await opened({ [KEY]: window.localStorage.getItem(KEY) ?? "" });
		page.render(<Probe />);
		await waitFor(() => assert.ok(store !== undefined));
		assert.deepEqual(store!.read().value, value);
		assert.deepEqual(page.errors, []);
	});
});
