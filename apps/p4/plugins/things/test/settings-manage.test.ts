// A workspace's Settings face's place-wide parts (`workspace-settings.tsx`; target §20) in a browser, on the real
// store: Delete behind its question, then the place above shows; Pi's This Pi for its owners alone, and no Move,
// Archive or Delete at Pi; each object the face reads held once (counted from the frames the page sends). Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, pageWorld } from "@earendil-works/p4/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE, inPi, openParty } from "./share-page.ts";

describe("a workspace's Settings: Delete and This Pi", { skip: BROWSER_SKIP }, () => {
	it("a workspace's Delete asks first, then the place above shows", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await inPi(w);
			await w.probe("settings");
			await press(w, "[data-things-delete-place]");
			await w.page.browser.settled("[data-things-delete-place-confirm]");
			await press(w, "[data-things-delete-place-confirm] [data-things-confirm-go]");
			await w.page.browser.wait(`!location.pathname.includes(${JSON.stringify(w.team)})`);
			const left = await w.store(async (store, ctx) => ((await store.workspace(w.team, ctx)) === undefined ? 0 : 1));
			assert.equal(left, 0, "deleted");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Pi's face: This Pi for its owners alone; no Move, Archive or Delete there", async () => {
		const owner = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			await owner.probe("settings", { w: owner.pi });
			for (const row of [
				"[data-things-start-app]",
				"[data-things-all-people-open]",
				"[data-things-all-groups-open]",
				"[data-things-all-links-open]",
			])
				await owner.shows(`[data-things-this-pi] ${row}`);
			await owner.shows(`${FACE} [data-things-manage]`);
			for (const absent of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
				assert.ok(await owner.gone(absent), absent);
			assert.deepEqual(owner.page.browser.errors, []);
		} finally {
			await owner.close();
		}
		const editor = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await inPi(editor);
			await editor.probe("settings", { w: editor.pi });
			await editor.shows(`${FACE} [data-things-manage]`);
			assert.ok(await editor.gone("[data-things-this-pi]"), "This Pi is its owners'");
		} finally {
			await editor.close();
		}
	});
});

describe("what the Settings face holds (counted from the frames the page sends)", { skip: BROWSER_SKIP }, () => {
	it("each object it reads held once, however many of its parts read it, a party's sheet over it too", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await w.thing("Plan", { kind: NotesKind.name });
			await w.recordFrames();
			await w.probe("settings");
			await w.shows(`${FACE} [data-things-here] [data-things-row]`);
			await w.shows(`${FACE} [data-things-from="${w.pi}"] [data-things-row]`);
			await w.shows(`${FACE} [data-things-share] [data-things-share-row]`);
			await w.shows(`${FACE} [data-things-manage] [data-things-opens-with]`);
			// A party's sheet over it, for a row set here (Anna's): nothing more held (no place above it).
			const anna = partyKey(w.party);
			await openParty(w, anna);
			await w.shows(`[data-things-why-line="${anna}"]`);
			const holds = (await w.holds()).filter(({ contract }) => contract.startsWith("pi.things."));
			const named = holds.map(({ contract, params }) => `${contract} ${params}`);
			assert.equal(new Set(named).size, named.length, `no object held twice: ${named.join(" | ")}`);
			assert.deepEqual(holds.map(({ contract }) => contract).sort(), FACE_HOLDS, named.join(" | "));
		} finally {
			await w.close();
		}
	});
});

/** The things layer's objects a workspace's Settings face holds for an Editor there (no Share), each once. */
const FACE_HOLDS: readonly string[] = [
	// The kinds' facts: Here and From <place>'s groups (override, one per place, an interface's heading).
	"pi.things.kinds",
	// Opens with's Default reads the path's rows ("As above").
	"pi.things.locate",
	// Here, From <place> and Hidden here: the one listing.
	"pi.things.managed-things-list",
	// Whether the reader is an owner (This Pi).
	"pi.things.me",
	// Share's people (a reader without Share holds nothing else of it).
	"pi.things.share-list",
	// The workspace itself, and its parent (the head's line, From Pi's heading, Archive is its parent's method).
	"pi.things.workspace",
	"pi.things.workspace",
];
