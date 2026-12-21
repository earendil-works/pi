// What a workspace's Settings face holds (`workspace-settings.tsx`; target §20) on page stand-ins
// (`things-stand-ins.tsx`: the things probe), counted from the frames the page sends: each object it reads held once,
// however many of its parts read it, a party's sheet over it too. And without the workspace's Rename (a Participant) its
// name is text and Opens with read only. In a browser (`settings-manage.test.ts`, `settings-opens-with.test.ts`):
// Delete and This Pi on the real store, and what Opens with offers and sets (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, partyKey, type ShareRow } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { FACE, sheetOf } from "./share-page.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const plan = ids.thing("plan", DocumentKind);

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Anna's own row in Team, set here: an Editor. */
const ANNAS_ROW: ShareRow = {
	partyKey: partyKey({ kind: "person", person: ANNA }),
	party: { kind: "person", person: ANNA },
	name: "Anna",
	unnamed: false,
	role: "editor",
	extras: [],
	from: null,
	by: { kind: "system", as: "maker" },
	set: "editor",
	rowHere: true,
	opens: true,
	extrasHere: [],
	owner: false,
	elevation: null,
};

/** Pi > Team, where the reader stands with `ticks`, holding Plan, its people Anna alone; a lamp from Pi above. */
function tree(ticks: StandInPlace["ticks"]): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		things: [{ thing: ids.thing("pi-lamp"), kind: ids.kind("roam-test.lamp"), name: "Lamp", ticks: ["read"] }],
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				ticks,
				people: [ANNAS_ROW],
				things: [{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"] }],
			},
		],
	};
}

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

describe("what the Settings face holds on stand-ins (counted from the frames the page sends)", () => {
	it("each object it reads held once, however many of its parts read it, a party's sheet over it too", async () => {
		page = await thingsProbe(
			"settings",
			{},
			{
				tree: tree(["move", "rename", "hide"]),
				kinds: [DocumentKind],
				// A registered app: Opens with offers it.
				facets: [{ name: "test-app", facet: testApp }],
			},
		);
		await present(`${FACE} [data-things-list] [data-things-row]`);
		await present(`${FACE} [data-things-row] [data-things-from="${PI}"]`);
		await present(`${FACE} [data-things-share] [data-things-share-row]`);
		await present(`${FACE} [data-things-manage] [data-things-opens-with]`);
		// A party's sheet over it, for a row set here (Anna's): nothing more held (no place above it).
		const anna = ANNAS_ROW.partyKey;
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${anna}"]`));
		await present(sheetOf(anna));
		await present(`[data-things-why-line="${anna}"]`);
		const holds = page.frames.holds().filter(({ contract }) => contract.startsWith("pi.things."));
		const named = holds.map(({ contract, params }) => `${contract} ${params}`);
		assert.equal(new Set(named).size, named.length, `no object held twice: ${named.join(" | ")}`);
		assert.deepEqual(holds.map(({ contract }) => contract).sort(), FACE_HOLDS, named.join(" | "));
	});
});

describe("a workspace's Settings without Rename on stand-ins", () => {
	it("without the workspace's Rename (a Participant) its name is text and Opens with read only", async () => {
		page = await thingsProbe(
			"settings",
			{},
			{
				tree: tree([]),
				kinds: [DocumentKind],
				facets: [{ name: "test-app", facet: testApp }],
			},
		);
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
