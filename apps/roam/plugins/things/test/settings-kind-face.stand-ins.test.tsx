// What a Settings face shows by its kind and its host (`thing-settings.tsx`, `workspace-settings.tsx`,
// `settings-up.tsx`; target §18 `Settings`, §20 "A place's Settings") on page stand-ins (`things-stand-ins.tsx`: the
// things probe), for an owner (every tick): a document (a view of its own) shows Share, Move and Delete but no Opens
// with (one view); a card (two views) offers Opens with; a tag (configuration) shows no Share; a host offering only
// Opens with and Inherit things leaves out a thing's Move and Delete (its Manage Rename alone), and a place's Move,
// Archive and Delete; Inherit things follows the list; the way up: a thing's face to its place's Settings, a place's to
// its parent's ("Global Settings"), none at Pi. Moved from the browser's `settings-kind-face.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace, StandInThing } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { CardKind, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { FACE } from "./share-page.ts";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const plan = ids.thing("plan", DocumentKind);
const card = ids.thing("card", CardKind);
const tag = ids.thing("tag", TagKind);
const piPlan = ids.thing("pi-plan", DocumentKind);

let page: PageStandIns | undefined;

afterEach(() => closed());

/** Closes the case's page once it reported no error. */
async function closed(): Promise<void> {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Whether nothing matches `selector`. */
const absent = (selector: string) => document.querySelector(selector) === null;

/**
 * Pi > Team, the owner with every tick: `inTeam` living in Team, `inPi` in Pi; Team showing Pi's things unless
 * `showsThings` says otherwise.
 */
function tree(inTeam: readonly StandInThing[], inPi: readonly StandInThing[], showsThings: boolean): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		things: inPi,
		children: [{ workspace: TEAM, kind: PLACE, name: "Team", things: inTeam, showsThings }],
	};
}

/**
 * The probe's `probe` page on `w`'s with `params`, over the owner's tree of `inTeam` and `inPi`, the document's and the
 * chrome fixtures' page facets beside it; the case's page before it closed first.
 */
async function probe(
	name: string,
	params: Readonly<Record<string, string>>,
	inTeam: readonly StandInThing[],
	inPi: readonly StandInThing[] = [],
	w: WorkspaceId = TEAM,
	showsThings = true,
): Promise<PageStandIns> {
	await closed();
	page = await thingsProbe(name, params, {
		w,
		tree: tree(inTeam, inPi, showsThings),
		kinds: [DocumentKind, CardKind, TagKind],
		// The document's page facet, with the registries it contributes to.
		builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
		// A registered app, which a place's Opens with offers.
		facets: [
			{ name: "chrome-kinds", facet: chromeKinds },
			{ name: "test-app", facet: testApp },
		],
		answers: () => null,
	});
	return page;
}

/** Team's things: a document, a card and a tag, each shared. */
const THINGS: readonly StandInThing[] = [
	{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"], shares: true },
	// A card's kind has no ticks: an owner is let in all the same (a tick of none of its kind's stands for that here).
	{ thing: card, kind: CardKind.name, name: "Card", ticks: ["let-in"], shares: true },
	{ thing: tag, kind: TagKind.name, name: "Tag", ticks: ["use"], shares: true },
];

describe("a Settings face by its kind and its host, on stand-ins", () => {
	it("shows Share where the kind has a view, Opens with with two, Move and Delete unless the host leaves them out", async () => {
		await probe("settings-thing", { t: plan }, THINGS);
		await present("[data-things-thing-settings]:not([data-drawing]) [data-things-delete]");
		for (const shown of ["[data-things-share]", "[data-things-move-open]"]) assert.ok(!absent(shown), shown);
		assert.ok(absent("[data-things-opens-with]"), "one view: nothing to choose");
		await probe("settings-thing", { t: card }, THINGS);
		await present("[data-things-manage] [data-things-opens-with]");
		await probe("settings-thing", { t: tag }, THINGS);
		await present("[data-things-thing-settings]:not([data-drawing]) [data-things-delete]");
		assert.ok(absent("[data-things-share]"), "configuration: shared through its place");
		// Hosted by an app with its own Move and Delete: Manage holds Rename alone for a document (one view).
		await probe("settings-thing-hosted", { t: plan }, THINGS);
		await present("[data-things-thing-settings]:not([data-drawing]) [data-things-share]");
		await present("[data-things-manage] [data-things-rename-start]");
		for (const gone of ["[data-things-opens-with]", "[data-things-move-open]", "[data-things-delete]"])
			assert.ok(absent(gone), `[data-things-manage] holds no ${gone}`);
	});

	it("a place's face hosted: Inherit things after New here, no Move, Archive or Delete", async () => {
		const piPlanRow: StandInThing = { thing: piPlan, kind: DocumentKind.name, name: "Pi plan", ticks: ["read"] };
		await probe("settings-hosted", {}, [], [piPlanRow]);
		const row = `[data-things-row="${piPlan}"]`;
		const toggle = "[data-things-shows-things]";
		await present(`${FACE} [data-things-list] ${row} [data-things-from="${PI}"]`);
		await present(`${FACE} [data-things-inherit] ${toggle}`);
		assert.match(
			document.querySelector(FACE)?.textContent ?? "",
			/Things.*Pi plan.*Inherit things/,
			"after the list",
		);
		assert.equal(document.querySelector("[data-things-inherit]")?.textContent, "Inherit things", "Inherit things");
		await present(`${FACE} [data-things-manage] [data-things-opens-with]`);
		for (const gone of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
			assert.ok(absent(gone), `no ${gone}`);
		// Switched off: Team shows nothing from Global (the call; the store's write is the browser's).
		await page!.user.click(await present(toggle));
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.map(({ method, params, args }) => ({ method, params, args })),
				[{ method: "setShowsThings", params: { workspace: TEAM }, args: { shown: false } }],
				"Team's things from above switched off",
			),
		);
		// Off: the switch says so (which rows come from above is the World's: the browser's).
		await probe("settings-hosted", {}, [], [piPlanRow], TEAM, false);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-things-inherit]")?.textContent ?? "",
				/Off: nothing from Global/,
				"says it is off",
			),
		);
		// Every Manage row for a host that names none.
		await probe("settings", {}, [], [piPlanRow]);
		await present(`${FACE} [data-things-delete-place]`);
	});

	it("goes up: a thing's face to its place's Settings, a place's to its parent's, none at Pi", async () => {
		await probe("settings-thing", { t: plan }, THINGS);
		const up = await present(`[data-things-settings-up="${TEAM}"]`);
		assert.equal(up.textContent, "Team Settings", "to Team's Settings");
		assert.equal(
			up.getAttribute("href"),
			`/at/w/${TEAM}/settings`,
			"a link to Team's Settings by its arrival address",
		);
		await probe("settings", {}, THINGS);
		const top = await present(`[data-things-settings-up="${PI}"]`);
		assert.equal(top.textContent, "Global Settings", "the root is Global");
		await probe("settings", {}, THINGS, [], PI);
		await present(`${FACE} [data-things-top-fixed]`);
		assert.ok(absent("[data-things-settings-up]"), "nothing above Pi");
	});
});
