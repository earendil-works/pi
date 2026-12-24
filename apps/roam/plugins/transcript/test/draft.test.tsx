// A person's draft (`draft.ts`) in a page: its words in the transcript's stored page slot `draft` and the rest
// (failure, refused sends put back, send count) in the slot `drafts` beside it, by person and draft key, so a reload of
// the plugin (a new declaration of the slots) finds them; the words stored per person and device and read back at the
// first render once the person is known (a chip's JSON subject as it was), a stored draft the chips' schema refuses
// dropped; an upload's chip never stored (the draft holding it page state), an old record's dropped when read back, an
// upload alone writing nothing that could evict words; an emptied draft's record removed; the composer's "not saved"
// from the slot's answer; the words outlasting every layout when storage is full (`evict: "last"`); a refused send
// comes back before what was written since, in the order sent.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { plugin, type SlotValue, slotOf } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useSyncExternalStore } from "react";
import { Known, storedPage, withFullStorage } from "../../../test/stored-slots.tsx";
import type { Message } from "../chips.tsx";
import { type DraftStore, useDraftStore } from "../draft.ts";

/** The record of a draft's words, as the base names it. */
const key = (person: PersonId, draft = "notes") => `pi.page-slot:${person}:pi.transcript.draft:${person}:${draft}`;

/** A stored record of draft words `value`, last used at `lastUse`, as the slot writes it. */
const saved = (value: unknown, lastUse: number) => ({ version: 1, lastUse, value, evict: "last" });
const record = (value: unknown, lastUse = 1) => JSON.stringify(saved(value, lastUse));

/** The slots as a reload of the plugin declares them again. */
const Words = plugin("pi.transcript").pageSlot<Message>("draft", {
	initial: [],
	stored: { version: 1, parse: (value) => value as Message, evict: "last" },
});
const Drafts = plugin("pi.transcript").pageSlot<SlotValue>("drafts", { initial: undefined });

/** First render once the page knows its person: the draft can read their stored words right away. */
async function opened(seed: (person: PersonId) => Readonly<Record<string, string>> = () => ({})) {
	const page = await storedPage(seed);
	const rendered: Message[] = [];
	let store: DraftStore | undefined;
	function Shown() {
		const drafts = useDraftStore(page.person, "notes");
		store = drafts;
		const { value } = useSyncExternalStore(drafts.subscribe, drafts.read);
		rendered.push(value);
		return (
			<output data-draft="">{value.map((segment) => (typeof segment === "string" ? segment : "")).join("")}</output>
		);
	}
	page.render(
		<Known>
			<Shown />
		</Known>,
	);
	await waitFor(() => assert.ok(store !== undefined));
	return { page, rendered, drafts: store!, name: key(page.person) };
}

// A fresh page is a separate case. Match the entire record the next case opens, except for its clock.
function assertStored(name: string, value: Message): void {
	const stored = JSON.parse(localStorage.getItem(name) ?? "null");
	assert.ok(stored?.lastUse > 0);
	assert.deepEqual(stored, saved(value, stored.lastUse));
}

const WITHOUT_UPLOAD: Message = ["see ", " here"];

const MENTION: MentionChip = {
	kind: "mention",
	id: "c1",
	label: "notes.md",
	type: "pi.files.file" as MentionTypeName,
	subject: { machine: "m1", path: "/code/notes.md", lines: [3, 20], from: null, whole: false },
};

const WITH_MENTION: Message = ["see ", MENTION];

describe("a draft", () => {
	it("keeps its words and state in page slots, where a new declaration of them finds them", async () => {
		const { page, drafts, name } = await opened();
		drafts.edit(["first"]);
		const one = drafts.sent();
		drafts.edit(["second"]);
		const two = drafts.sent();
		drafts.edit(["later"]);
		// Answered out of order: each comes back where it was sent, before what was written since.
		drafts.refused(["second"] satisfies Message, "full", two);
		drafts.refused(["first"] satisfies Message, "full", one);
		await waitFor(() => assert.equal(page.screen.getByText(/later/).textContent, "first\nsecond\nlater"));
		const words = slotOf(page.host, Words, `${page.person}:notes`).read();
		assert.deepEqual(words, ["first", "\n", "second", "\n", "later"]);
		const state = slotOf(page.host, Drafts, `${page.person}:notes`).read() as {
			readonly failure: string;
			readonly sends: number;
			readonly restored: readonly unknown[];
		};
		assert.equal(state.failure, "full");
		assert.equal(state.sends, 2);
		assert.equal(state.restored.length, 2);
		assert.deepEqual(JSON.parse(localStorage.getItem(name) ?? "null")?.value, words, "the words stored");
		assert.equal(JSON.parse(localStorage.getItem(name) ?? "null")?.evict, "last", "given up last");
	});

	it("reads its stored words at its first render", async () => {
		const { rendered } = await opened((person) => ({ [key(person)]: record(["kept"]) }));
		assert.deepEqual(rendered[0], ["kept"], "the first render shows the stored words");
	});

	it("drops a stored draft the chips' schema refuses", async () => {
		const { drafts } = await opened((person) => ({
			[key(person)]: record([{ kind: "unknown" }]),
		}));
		assert.deepEqual(drafts.read().value, []);
	});

	it("never stores an upload's chip: the words are stored without it, the draft keeps it for the page", async () => {
		const { drafts, name } = await opened();
		const upload = { kind: "upload", id: "u1", label: "photo.png" } as const;
		drafts.edit(["see ", upload, " here"]);
		assert.deepEqual(drafts.read().value, ["see ", upload, " here"], "the draft shows the chip");
		assert.deepEqual(
			JSON.parse(localStorage.getItem(name) ?? "null")?.value,
			["see ", " here"],
			"the record holds no upload chip",
		);
		assertStored(name, WITHOUT_UPLOAD);
	});

	it("reads back just the words around an upload", async () => {
		const { drafts } = await opened((person) => ({ [key(person)]: record(WITHOUT_UPLOAD) }));
		assert.deepEqual(drafts.read().value, ["see ", " here"]);
	});

	// The editor is given the draft at each change: a value between the two slots' changes (the new words without the
	// chip) dropped the chip just attached, so nothing uploaded (attach.test.ts).
	it("shows its readers only whole drafts as a chip comes and goes, never the words without it", async () => {
		const { drafts } = await opened();
		const upload = { kind: "upload", id: "u1", label: "photo.png" } as const;
		const before: Message = ["see "];
		const withChip: Message = ["see ", upload];
		const after: Message = ["see ", "it"];
		drafts.edit(before);
		const seen: Message[] = [];
		const stop = drafts.subscribe(() => seen.push(drafts.read().value));
		drafts.edit(withChip);
		drafts.edit(after);
		stop();
		const whole = [before, withChip, after];
		assert.deepEqual(
			seen.filter((value) => !whole.includes(value)).length,
			0,
			"every value read between changes is a whole draft",
		);
	});

	it("drops an old record's upload chips as it is read back, keeping the words around them", async () => {
		const upload = { kind: "upload", id: "u1", label: "photo.png" };
		const { drafts } = await opened((person) => ({ [key(person)]: record(["before ", upload, " after"]) }));
		assert.deepEqual(drafts.read().value, ["before ", " after"], "the upload's chip left out");
	});

	// Astra, milestone 2 review: an upload-only edit on a full storage evicted another draft's words for a record that
	// can't be read back.
	it("writes nothing for a draft of uploads and their spaces alone, so a full storage gives up no other draft", async () => {
		const words = record(["real draft words ".repeat(30)], 1);
		const { page, drafts, name } = await opened((person) => ({ [key(person, "other")]: words }));
		const other = key(page.person, "other");
		await withFullStorage(async (tried) => {
			const upload = { kind: "upload", id: "u1", label: "photo.png" } as const;
			const second = { kind: "upload", id: "u2", label: "notes.txt" } as const;
			// An upload alone, and as a paste leaves them in the browser: each chip with the space the editor puts after it.
			for (const value of [[upload], [upload, " "], [upload, " ", second, " "]] satisfies Message[]) {
				drafts.edit(value);
				assert.deepEqual(drafts.read().value, value);
				assert.equal(localStorage.getItem(other), words, "the other draft kept");
				assert.equal(localStorage.getItem(name), null, "no record for the chips and their spaces");
			}
			assert.equal(tried.size, 0);
		});
		// Without a chip a space is the person's: stored as typed.
		drafts.edit([" "]);
		assert.deepEqual(JSON.parse(localStorage.getItem(name) ?? "null")?.value, [" "], "a typed space kept");
	});

	it("removes an emptied draft's record", async () => {
		const { drafts, name } = await opened((person) => ({ [key(person)]: record(["kept"]) }));
		drafts.sent();
		assert.equal(localStorage.getItem(name), null, "the emptied draft's record removed");
		assert.deepEqual(drafts.read().value, []);
	});

	it("says it isn't saved while storage can't keep it, and no longer once it can", async () => {
		const { drafts } = await opened();
		const { thrown } = await withFullStorage(async () => {
			drafts.edit(["words"]);
			assert.equal(drafts.read().unsaved, true, "not saved while storage is full");
		});
		assert.equal(thrown.length, 0);
		drafts.edit(["words", " more"]);
		assert.equal(drafts.read().unsaved, false);
	});

	it("outlasts every layout when storage is full: the layouts go, an older draft stays", async () => {
		// A layout taking over half of Chromium's storage and a draft older than it.
		const layoutKey = (person: PersonId) => `pi.page-slot:${person}:pi.coding.area:s1`;
		const { page, drafts, name } = await opened((person) => ({
			[key(person, "other")]: record(["older words"], 1),
			[layoutKey(person)]: JSON.stringify({ version: 1, lastUse: 5, value: "x".repeat(2_900_000) }),
		}));
		const layout = layoutKey(page.person);
		const other = key(page.person, "other");
		// A paste that fits only once the layout went. Make the real write in a second realm: its quota error
		// isn't an instance of this window's DOMException, so the slot must recognize it by name.
		const frame = document.body.appendChild(document.createElement("iframe"));
		const storage = frame.contentWindow!.localStorage;
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = storage.setItem.bind(storage);
		try {
			drafts.edit(["y".repeat(2_600_000)]);
		} finally {
			Storage.prototype.setItem = write;
			frame.remove();
		}
		assert.equal(drafts.read().unsaved, false, "the paste saved once the layout went");
		assert.equal(localStorage.getItem(layout), null, "the layout given up");
		assert.notEqual(localStorage.getItem(other), null, "the older draft kept");
		assert.equal(JSON.parse(localStorage.getItem(name) ?? "null")?.value?.[0]?.length, 2_600_000);
	});

	// Page audit round 2 (transcript-a P6): two sends whose uploads failed came back as messages taken back, each before
	// the others (the later send first) and each taking the focus as the transcript's Edit does.
	it("puts sends that couldn't go back in the order sent, with no failure and no focus request", async () => {
		const { page, drafts } = await opened();
		let focused = 0;
		const stop = drafts.onFocus(() => focused++);
		drafts.edit(["first"]);
		const one = drafts.sent();
		drafts.edit(["second"]);
		const two = drafts.sent();
		drafts.edit(["later"]);
		drafts.returned(["second"] satisfies Message, two);
		drafts.returned(["first"] satisfies Message, one);
		await waitFor(() => assert.equal(page.screen.getByText(/later/).textContent, "first\nsecond\nlater"));
		assert.equal(drafts.read().failure, undefined);
		assert.equal(focused, 0);
		stop();
	});

	it("keeps a mention chip with a nested subject as it was, through storage", async () => {
		const { drafts, name } = await opened();
		drafts.edit(WITH_MENTION);
		assertStored(name, WITH_MENTION);
	});

	it("reads a mention chip with a nested subject as it was", async () => {
		const { drafts } = await opened((person) => ({ [key(person)]: record(WITH_MENTION) }));
		assert.deepEqual(drafts.read().value, WITH_MENTION);
	});
});
