// What a workspace's Settings face holds (`workspace-settings.tsx`; target §20) in a page
// (`things-page.tsx`: the things probe), counted from the frames the page sends: each object it reads held once,
// however many of its parts read it, a party's sheet over it too. And without the workspace's Rename (a Participant) its
// name is text and Opens with read only. In a browser (`settings-manage.test.ts`, `settings-opens-with.test.ts`):
// Delete and This Pi on the real store, and what Opens with offers and sets (ERNDL-1768).
// roam-test: plugins test/plugins/test-app

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { FACE, sheetOf } from "./share-selectors.ts";
import { present, thingsPage } from "./things-page.tsx";

/** Team's Settings for Anna with role `as` there, Team holding Plan; Lamp from Pi above, and an app to open with. */
const opened = (as: "editor" | "participant") =>
	thingsPage({ as, facets: [{ name: "test-app", facet: testApp }] }, async ({ pi, thing }) => {
		await thing(DocumentKind, "Lamp", pi);
		await thing(DocumentKind, "Plan");
		return { probe: "settings", pi };
	});

/** The things layer's objects held by the page and its Settings face for an Editor there (no Share), each once. */
const FACE_HOLDS: readonly string[] = [
	// Page-wide: the install's default app.
	"pi.things.default-app",
	// What pi.json and the device policy set and lock (a locked kind's lines, Hide offered or not).
	"pi.things.file-policy",
	// The kinds' facts: the Things groups (override first, an interface's heading).
	"pi.things.kinds",
	// The path names inherited rows and supplies the Opens with default.
	"pi.things.locate",
	// Things and Disabled here: the one listing.
	"pi.things.managed-things-list",
	// Whether the reader is an owner (This Pi).
	"pi.things.me",
	// Page-wide: the public base for Copy link.
	"pi.things.public-base",
	// Share's people (a reader without Share holds nothing else of it).
	"pi.things.share-list",
	// The workspace itself, and its parent (the head's line, Archive is its parent's method).
	"pi.things.workspace",
	"pi.things.workspace",
];

describe("what the Settings face holds (counted from the frames the page sends)", () => {
	it("each object it reads held once, however many of its parts read it, a party's sheet over it too", async () => {
		const { page, pi } = await opened("editor");
		await present(`${FACE} [data-things-list] [data-things-row]`);
		await present(`${FACE} [data-things-row] [data-things-from="${pi}"]`);
		await present(`${FACE} [data-things-share] [data-things-share-row]`);
		await present(`${FACE} [data-things-manage] [data-things-opens-with]`);
		// A party's sheet over it, for a row set here (Anna's): nothing more held (no place above it).
		const anna = partyKey({ kind: "person", person: page.person });
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${anna}"]`));
		await present(sheetOf(anna));
		await present(`[data-things-why-line="${anna}"]`);
		const holds = page.frames.holds().filter(({ contract }) => contract.startsWith("pi.things."));
		const named = holds.map(({ contract, params }) => `${contract} ${params}`);
		assert.equal(new Set(named).size, named.length, `no object held twice: ${named.join(" | ")}`);
		assert.deepEqual(holds.map(({ contract }) => contract).sort(), FACE_HOLDS, named.join(" | "));
	});
});

describe("a workspace's Settings without Rename", () => {
	it("without the workspace's Rename (a Participant) its name is text and Opens with read only", async () => {
		await opened("participant");
		await present(`${FACE} [data-things-head] [data-things-name]`);
		const opensWith = await present("[data-things-opens-with]");
		assert.ok(document.querySelector("[data-things-rename-open]") === null, "no Rename");
		assert.equal(
			opensWith.querySelector('[role="combobox"]') === null,
			true,
			"Opens with is words alone without Rename",
		);
	});
});
