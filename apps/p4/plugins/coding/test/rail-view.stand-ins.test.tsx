// The rail's views (`rail-view.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`, `rail-dialogs.tsx`) in the coding app on
// page stand-ins (`coding-stand-ins.tsx`), with the exact history moves of each step: a place's Settings from its ⋯ in
// one step; a place's and a session's row dragged as their mentions, with their address; a project's + with Session opening the start screen there, Back returning; search and then + New (no rail
// menu), no headings, each session once, sessions then places then things (on by the rail foot's things switch);
// + New opens the add sheet at once (Recommended first), Back closes it; a place opening with another app: its icon
// labelled, a click on it leaves the coding app for that app in one step, Back returns, a session below it stays in the
// coding app with no "Open in" in its ⋯, its link by id at once and its mark once its own facts are in; a level's
// sessions all shown, newest first; archiving the shown session opens the one below it in place; a plugin's
// section, its rows open and have their menus, a row menu's Settings opens the Settings face and Back returns; a
// plugin's thing rows and sessions below a folded place have their menus, Hide on a shown override thing with things
// off; a plugin's thing in a folded session linked as the rail knows it; a folded session renamed from its menu; a
// redesign replacing `RailView` with `replaces`. The rest in a browser on the real server: `rail-view.test.ts`
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { mentionPart, WorkspaceMention } from "@earendil-works/p4/v1/mentions";
import { SessionMention, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { DESKTOP, ids, PHONE, Place, type Viewport } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { droppedMentions } from "@earendil-works/p4/v1/web/mentions";
import { fireEvent, waitFor } from "@testing-library/dom";
import { agentOf } from "../../../test/agent-stand-in.ts";
import { at, codingStandIns, LOOSE, P3, PI, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { dragData } from "../../../test/drag-data.ts";
import { pathTo } from "../../../test/page-tools.ts";
import codingDeepPins from "../../../test/plugins/coding-deep-pins/web.tsx";
import codingPins from "../../../test/plugins/coding-pins/web.tsx";
import codingRailReplaced from "../../../test/plugins/coding-rail-replaced/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("the rail", () => {
	it("opens a place's Settings from its ⋯ in one step (desktop)", async () => {
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP }, context);
		await page.user.click(await present(`[data-coding-item='${P3}'] [data-coding-more]`));
		const before = page.log.moves.length;
		await page.user.click(await present('[data-coding-action="pi.coding.settings"]'));
		const settings = pathTo([PI, P3], "/-/~settings?app=pi.coding.app");
		await waitFor(() => assert.equal(page!.history.url, settings));
		assert.deepEqual(
			page.log.moves.slice(before),
			[
				{ kind: "push", to: `/at/w/${P3}/settings?from=pi.coding.app` },
				{ kind: "replace", to: settings },
			],
			"Settings opens in one step: its arrival address pushed, then replaced by the full address",
		);
		assert.deepEqual(page.errors, []);
	});

	it("drags a place's row as its workspace mention, a session's as its session mention, with the row's address (desktop)", async () => {
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP, builtIns: ["sessions"] }, context);
		const dragged = async (selector: string) => {
			const data = dragData();
			fireEvent.dragStart(await present(selector), { dataTransfer: data });
			return { data, dropped: droppedMentions(data as DataTransfer) };
		};
		const place = await dragged(`[data-coding-row='${P3}']`);
		assert.deepEqual(place.dropped, {
			from: P3,
			mentions: [mentionPart(WorkspaceMention, { workspace: P3 }, "p3")],
		});
		const address = new URL(document.querySelector<HTMLAnchorElement>(`[data-coding-row='${P3}']`)!.href).href;
		assert.equal(place.data.getData("text/uri-list"), address);
		assert.equal(place.data.getData("text/plain"), address);
		const session = await dragged(`[data-coding-row='${LOOSE}']`);
		assert.deepEqual(session.dropped?.mentions, [mentionPart(SessionMention, { session: LOOSE }, "Loose ends")]);
		assert.deepEqual(page.errors, []);
	});
});

/** On a phone, opens the rail's drawer with ☰ (a desktop's rail shows already). */
async function openRail(on: PageStandIns, viewport: Viewport): Promise<void> {
	if (!viewport.phone) return;
	await on.user.click(await present("[data-coding-rail-open]"));
	await present("[data-coding-drawer] [data-coding-rail]");
}

/** The ids of level `level`'s own items in the rail, in order (not those of a level below one of them). */
const itemsAt = (level: string) =>
	[...document.querySelectorAll<HTMLElement>(`[data-coding-level='${level}'] [data-coding-item]`)]
		.filter((e) => e.parentElement?.closest<HTMLElement>("[data-coding-level]")?.dataset.codingLevel === level)
		.map((e) => e.dataset.codingItem);

/** Pi's coding tools: a thing of Pi's own. */
const tools = ids.thing("tools", CodingToolsKind);

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the rail (${form})`, () => {
		it(`starts a session from a project's ⋯ New…: its start screen there, Back to where the person was (${form})`, async () => {
			const start = at([PI, LOOSE]);
			page = await codingStandIns({ address: start, viewport }, context);
			await present(`[data-coding-session='${LOOSE}']`);
			await openRail(page, viewport);
			// No "+" on a row: New… is the row menu's.
			assert.ok(document.querySelector("[data-coding-row-new]") === null, "no row +");
			await page.user.click(await present(`[data-coding-item='${P3}'] [data-coding-more]`));
			await page.user.click(await present("[data-coding-action='pi.coding.new']"));
			// The add sheet at the project, Session first; a pick of it opens the start screen there (no make step).
			await page.user.click(await present('[data-things-recommended] [data-things-make="pi.sessions.session"]'));
			await present("[data-coding-start-composer]");
			await waitFor(() => assert.ok(document.querySelector("[data-things-add-thing]") === null, "the sheet closed"));
			assert.equal(document.querySelector("[data-coding-where]")?.textContent, "p3");
			// The sheet's entry replaced by the start screen.
			assert.deepEqual(page.log.moves.at(-1), {
				kind: "replace",
				to: pathTo([PI, LOOSE], `/-/~new/${P3}?app=pi.coding.app`),
			});
			page.back();
			await waitFor(() => assert.equal(page!.history.url, start));
			await waitFor(() => assert.ok(document.querySelector("[data-things-add-thing]") === null, "no sheet"));
			assert.deepEqual(page.errors, []);
		});

		// Mario, 2026-12-08: the rail was four rows of chrome, headings, Active repeating the session, a tree-hide button.
		it(`draws search above + New and its ⋯, no headings, each session once; the foot's switch shows things (${form})`, async () => {
			page = await codingStandIns(
				{
					address: at([PI, LOOSE]),
					viewport,
					thingsInPi: [{ thing: tools, kind: CodingToolsKind.name, name: "Tools", ticks: ["read"] }],
				},
				context,
			);
			await present(`[data-coding-session='${LOOSE}']`);
			await openRail(page, viewport);
			const rail = viewport.phone
				? "[data-coding-drawer] [data-coding-rail]"
				: "[data-coding-sidebar] [data-coding-rail]";
			await present(`${rail} [data-coding-row='${P3}']`);
			await present(`${rail} input[aria-label="Search messages"]`);
			// With search blank, + New and its ⋯ share one row above the sections.
			const top = document.querySelector(`${rail} [data-coding-browse]`)!;
			assert.deepEqual(
				[...top.children].map((e) => e.tagName + ((e as HTMLElement).dataset.codingSection ?? "")),
				["DIV", "SECTIONpi.coding.places"],
			);
			assert.ok(document.querySelector(`${rail} > div [data-coding-new]`) !== null, "+ New on top");
			assert.equal(top.firstElementChild?.children.length, 2, "+ New and its ⋯ alone");
			assert.ok(document.querySelector(`${rail} h3`) === null, "no headings");
			// The session once (no Active repeating it), before the place.
			assert.equal(document.querySelectorAll(`${rail} [data-coding-row='${LOOSE}']`).length, 1);
			assert.deepEqual(itemsAt(PI), [LOOSE, P3]);
			// Things on (the rail foot's switch): Pi's own things after its sessions and places.
			const foot = viewport.phone
				? "[data-coding-drawer] [data-coding-rail-foot]"
				: "[data-coding-sidebar] [data-coding-rail-foot]";
			await page.user.click(await present(`${foot} [data-coding-things-switch='off']`));
			await present(`${foot} [data-coding-things-switch='on'][aria-pressed='true']`);
			await present(`${rail} [data-coding-level='${PI}'] [data-coding-thing]`);
			assert.deepEqual(itemsAt(PI), [LOOSE, P3, tools]);
			assert.ok(document.querySelector(`${rail} [data-things-from]`) === null, "no from");
			assert.deepEqual(page.errors, []);
		});

		it(`opens the start screen at the root from + New; Back returns (${form})`, async () => {
			const start = at([PI, LOOSE]);
			page = await codingStandIns({ address: start, viewport }, context);
			await present(`[data-coding-session='${LOOSE}']`);
			await openRail(page, viewport);
			await page.user.click(await present(`[data-coding-rail='${PI}'] > div [data-coding-new]`));
			await present("[data-coding-start-composer]");
			assert.ok(document.querySelector("[data-things-add-thing]") === null, "no add sheet");
			assert.equal(page.history.url, pathTo([PI, LOOSE], `/-/~new/${PI}?app=pi.coding.app`));
			page.back();
			await waitFor(() => assert.equal(page!.history.url, start));
			assert.deepEqual(page.errors, []);
		});

		it(`lists the recommended kinds and New thing… in + New's ⋯; New thing… opens the add sheet, Back closes it (${form})`, async () => {
			const start = at([PI]);
			page = await codingStandIns({ address: start, viewport }, context);
			await openRail(page, viewport);
			await page.user.click(await present(`[data-coding-rail='${PI}'] > div [data-coding-new-more]`));
			await present("[data-coding-new-menu] [data-coding-new-entry='any']");
			// Recommended at Pi in the coding app, as the reader may make them, then New thing… last.
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-coding-new-menu] [data-coding-new-entry]")].map(
					(e) => e.dataset.codingNewEntry,
				),
				["pi.sessions.session", "pi.coding.project", "any"],
			);
			await page.user.click(await present("[data-coding-new-menu] [data-coding-new-entry='any']"));
			await present(`[data-things-add-thing='${PI}'] [data-things-recommended]`);
			page.back();
			await waitFor(() => assert.ok(document.querySelector("[data-things-add-thing]") === null, "closed"));
			assert.equal(page.history.url, start);
			assert.deepEqual(page.errors, []);
		});

		it(`starts a session from + New's ⋯ New Session (${form})`, async () => {
			page = await codingStandIns({ address: at([PI]), viewport }, context);
			await openRail(page, viewport);
			await page.user.click(await present(`[data-coding-rail='${PI}'] > div [data-coding-new-more]`));
			await page.user.click(await present("[data-coding-new-menu] [data-coding-new-entry='pi.sessions.session']"));
			await present("[data-coding-start-composer]");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-new-menu]") === null, "the menu closed"));
			assert.equal(page.history.url, pathTo([PI], `/-/~new/${PI}?app=pi.coding.app`));
			assert.deepEqual(page.errors, []);
		});
	});
}

/** The test app's app a place opens with. */
const BOARD = ids.view("p4-test-app.global");

/** The test app's page facet (its apps). */
const TEST_APP = [{ name: "test-app", facet: testApp }];

describe("a place opening with another app in the rail", () => {
	it("draws its icon, its row leaves the coding app in one step, a session below it stays; Back returns (desktop)", async () => {
		const below = ids.session("on-the-board");
		const start = at([PI]);
		page = await codingStandIns(
			{
				address: start,
				viewport: DESKTOP,
				facets: TEST_APP,
				inP3: [{ workspace: below, kind: SessionWorkspace.name, name: "On the board" }],
				p3OpensWith: { kind: "app", app: BOARD },
			},
			context,
		);
		const icon = await present(`[data-coding-item='${P3}'] [data-coding-opens-in]`);
		assert.equal(icon.getAttribute("aria-label"), "Opens in Global");
		let before = page.log.moves.length;
		await page.user.click(await present(`[data-coding-row='${P3}']`));
		const board = pathTo([PI, P3], `?app=${BOARD}`);
		await waitFor(() => assert.equal(page!.history.url, board));
		await present(`[data-app="${BOARD}"]`);
		assert.deepEqual(page.log.moves.slice(before), [
			{ kind: "push", to: `/at/w/${P3}?from=pi.coding.app` },
			{ kind: "replace", to: board },
		]);
		page.back();
		await waitFor(() => assert.equal(page!.history.url, start));
		// A session below it stays in the coding app (only the place's own Opens with leaves), without the icon, and its
		// ⋯ offers no "Open in": the place's app is reached through the place.
		await page.user.click(await present(`[data-coding-fold='${P3}']`));
		const row = await present(`[data-coding-row='${below}']`);
		assert.ok(row.querySelector("[data-coding-opens-in]") === null, "no icon on the session");
		before = page.log.moves.length;
		await page.user.click(row);
		await waitFor(() => assert.equal(page!.history.url, at([PI, P3, below])));
		assert.equal(page.log.moves[before]?.kind, "push", "one step");
		page.back();
		await waitFor(() => assert.equal(page!.history.url, start));
		await page.user.click(await present(`[data-coding-row='${below}'] ~ [data-coding-more]`));
		await present("[data-coding-action='pi.coding.rename']");
		assert.ok(document.querySelector("[data-coding-action='pi.coding.open-in']") === null, "no Open in");
		assert.deepEqual(page.errors, []);
	});
});

/** Six sessions in Pi, newest first, after which Loose ends (never touched) is the oldest. */
const NEWER = [1, 2, 3, 4, 5, 6].map((n) => ids.session(`s${n}`));

/** Pi's own items in order, by id. */
const linesAtPi = () =>
	[...document.querySelectorAll<HTMLElement>(`[data-coding-level='${PI}'] [data-coding-item]`)]
		.filter((e) => e.parentElement?.closest<HTMLElement>("[data-coding-level]")?.dataset.codingLevel === PI)
		.map((e) => e.dataset.codingItem);

describe("a level's sessions", () => {
	it("show every one, newest first, then the level's places: none folded away (desktop)", async () => {
		const inPi = NEWER.map((session, i) => ({
			...sessionPlace(session, `S${i + 1}`),
			facts: { touchedAt: ids.epochMs(100 - i) },
		}));
		page = await codingStandIns({ address: at([PI, NEWER[0]!]), viewport: DESKTOP, inPi }, context);
		await present(`[data-coding-item='${LOOSE}']`);
		assert.deepEqual(linesAtPi(), [...NEWER, LOOSE, P3]);
		assert.deepEqual(page.errors, []);
	});

	it("archiving the shown one opens the one below it in its place; another's archive moves nothing (desktop)", async () => {
		const inPi = NEWER.map((session, i) => ({
			...sessionPlace(session, `S${i + 1}`),
			facts: { touchedAt: ids.epochMs(100 - i) },
		}));
		page = await codingStandIns(
			{
				address: at([PI, NEWER[1]!]),
				viewport: DESKTOP,
				inPi,
				answers: (call) => (call.method === "archiveWorkspace" ? { archived: true } : undefined),
			},
			context,
		);
		const archive = async (session: string) => {
			await page!.user.click(await present(`[data-coding-item='${session}'] [data-coding-more]`));
			await page!.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.archive']"));
			await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") === null, "the menu closed"));
		};
		const before = page.log.moves.length;
		await archive(NEWER[4]!);
		assert.equal(page.log.moves.length, before, "not the shown one: no move");
		await archive(NEWER[1]!);
		await waitFor(() => assert.equal(page!.history.url, at([PI, NEWER[2]!])));
		assert.ok(
			page.log.moves.slice(before).every((move) => move.kind === "replace"),
			"in place: Back never returns to it",
		);
		assert.deepEqual(page.errors, []);
	});
});

// A place opening with another app links by its id at once (the page resolves the app on arrival); its mark waits for
// its own facts.
describe("a rail link before the place's own facts are in", () => {
	it("links the place by id at once, draws its app's mark once its facts are in, and its tap opens that app (desktop)", async () => {
		const blog = ids.workspace("blog");
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: TEST_APP,
				inP3: [{ workspace: blog, kind: Place.name, name: "Blog", opensWith: { kind: "app", app: BOARD } }],
			},
			context,
		);
		// Folded at Pi: open p3 with Blog's own hold held back.
		const fold = await present(`[data-coding-fold='${P3}'][aria-expanded='false']`);
		page.frames.gate(blog);
		await page.user.click(fold);
		await waitFor(() => assert.ok(page!.frames.held().length > 0, "Blog's hold held back"));
		const row = await present(`[data-coding-row='${blog}']`);
		assert.equal(row.getAttribute("href"), `/at/w/${blog}?from=pi.coding.app`, "a link by id at once");
		assert.ok(row.querySelector("[data-coding-opens-in]") === null, "no mark before its facts");
		page.frames.release();
		await present(`[data-coding-row='${blog}'] [data-coding-opens-in]`);
		await page.user.click(document.querySelector<HTMLElement>(`[data-coding-row='${blog}']`)!);
		await waitFor(() => assert.equal(page!.history.url, pathTo([PI, P3, blog], `?app=${BOARD}`)));
		assert.deepEqual(page.errors, []);
	});
});

// Astra, 4b round 1: apps.md's redesign recipe lost to the built-in rail without `replaces`.
describe("a redesigned rail", () => {
	it("replaces RailView through Components with replaces, the sections drawn over the model (desktop)", async () => {
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [{ name: "coding-rail-replaced", facet: codingRailReplaced }],
			},
			context,
		);
		await present(`[data-test-my-rail='${PI}'] [data-coding-places]`);
		assert.ok(document.querySelector("[data-coding-rail]") === null, "the built-in rail replaced");
		assert.deepEqual(page.errors, []);
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`a plugin's section in the rail (${form})`, () => {
		it(`draws its rows: they open and have menus; a menu's Settings opens Settings, Back returns (${form})`, async () => {
			page = await codingStandIns(
				{ address: at([PI, P3]), viewport, facets: [{ name: "coding-pins", facet: codingPins }] },
				context,
			);
			const rail = viewport.phone ? "[data-coding-drawer]" : "[data-coding-sidebar]";
			// The rail stays mounted (the phone's drawer keeps it while closed): the section holds with the drawer never
			// opened.
			await waitFor(() => assert.ok((window as { pinnedHeld?: number }).pinnedHeld !== undefined, "held"));
			await openRail(page, viewport);
			await page.user.click(await present(`${rail} [data-test-pinned] [data-coding-row='${LOOSE}']`));
			await present(`[data-coding-session='${LOOSE}']`);
			// The plugin's row has the row menu.
			await openRail(page, viewport);
			await page.user.click(await present(`${rail} [data-test-pinned] [data-coding-more]`));
			await present("[data-coding-action='pi.coding.rename']");
			// Closed again: Escape on a desktop's menu; on a phone Back closes its sheet and the drawer (one entry for the
			// stack of sheets).
			if (viewport.phone) page.back();
			else await page.user.keyboard("{Escape}");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-action]") === null, "the menu closed"));
			if (viewport.phone)
				await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer] [data-coding-rail]") === null));
			// Its row menu's Settings opens its Settings face; Back returns.
			const here = page.history.url;
			await openRail(page, viewport);
			await page.user.click(await present(`${rail} [data-test-pinned] [data-coding-more]`));
			await page.user.click(await present("[data-coding-action='pi.coding.settings']"));
			await present('[data-things-settings="workspace"]');
			page.back();
			await waitFor(() => assert.ok(document.querySelector("[data-things-settings]") === null, "Back returns"));
			assert.equal(page.history.url, here);
			assert.deepEqual(page.errors, []);
		});
	});

	// Opus and Astra, 4b round 1: a row the tree doesn't hold (a plugin's section's thing or session, its place folded)
	// kept a loading menu; a folded session's Rename was refused once its menu had closed for the dialog.
	describe(`the rail's menus on rows the tree doesn't hold (${form})`, () => {
		const deep = () =>
			codingStandIns(
				{
					address: at([PI]),
					viewport,
					facets: [{ name: "coding-deep-pins", facet: codingDeepPins }],
					thingsInP3: [
						{ thing: ids.thing("plan"), kind: ids.kind("p4-test.plain"), name: "Plan", ticks: ["read"] },
					],
				},
				context,
			);

		it(`a plugin's thing row and a session below a folded place have their menus (${form})`, async () => {
			page = await deep();
			await openRail(page, viewport);
			await present(`[data-coding-fold='${P3}'][aria-expanded='false']`);
			await page.user.click(
				await present("[data-test-deep-things='place'] [data-test-pin-from='here'] [data-coding-more]"),
			);
			await present("[data-coding-action='pi.coding.rename']");
			await page.user.keyboard("{Escape}");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-action]") === null, "closed"));
			await page.user.click(await present("[data-test-deep-sessions] [data-coding-more]"));
			await present("[data-coding-action='pi.coding.rename']");
			assert.deepEqual(page.errors, []);
		});

		it(`renames a folded session from its menu: the dialog keeps what its call needs (${form})`, async () => {
			page = await codingStandIns(
				{
					address: at([PI]),
					viewport,
					// The rename as the server makes it: the row's new name.
					answers: (call) => {
						if (call.method !== "setName") return undefined;
						page!.behavior.rename(LOOSE, (call.args as { name: string }).name);
						return null;
					},
				},
				context,
			);
			await openRail(page, viewport);
			await page.user.click(await present(`[data-coding-item='${LOOSE}'] [data-coding-more]`));
			await page.user.click(await present("[data-coding-action='pi.coding.rename']"));
			// The name a field in place (a rename-only sheet on a desktop, the sheet's head on a phone): Enter saves.
			const field = await present("[data-things-row-rename]");
			await page.user.clear(field);
			await page.user.type(field, "Renamed loose{Enter}");
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-coding-row='${LOOSE}']`)?.textContent, "Renamed loose"),
			);
			assert.deepEqual(
				page.log.calls.map(({ contract, params, method, args }) => ({ contract, params, method, args })),
				[
					{
						contract: "pi.things.workspace",
						params: { workspace: LOOSE },
						method: "setName",
						args: { name: "Renamed loose" },
					},
				],
				"one rename, of the session",
			);
			assert.deepEqual(page.errors, []);
		});

		// Astra, 4b round 1 recheck: a folded session's thing waited for a hold of the session the tree never makes.
		it(`links a plugin's thing in a folded session as the rail knows it (${form})`, async () => {
			page = await deep();
			await openRail(page, viewport);
			const thing = await present(
				"[data-test-deep-things='session'] [data-test-pin-from='here'] [data-coding-thing]",
			);
			// Its target by id from the coding app: the page resolves it on arrival.
			await waitFor(() =>
				assert.equal(thing.getAttribute("href"), `/at/w/${LOOSE}/t/${agentOf(LOOSE)}?from=pi.coding.app`),
			);
			assert.deepEqual(page.errors, []);
		});
	});
}

// Things-decisions 235: Hide on a shown override thing from above hides its kind from above here.
describe("the rail's menu on an override thing from above", () => {
	it("offers Hide on a shown override thing from above, things off (desktop)", async () => {
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [{ name: "coding-deep-pins", facet: codingDeepPins }],
				kinds: [CodingToolsKind],
				thingsInPi: [{ thing: tools, kind: CodingToolsKind.name, name: "Tools", ticks: ["read"] }],
			},
			context,
		);
		const above = `[data-test-deep-things='place'] [data-test-pin-kind='${CodingToolsKind.name}'][data-test-pin-from='above']`;
		await page.user.click(await present(`${above} [data-coding-more]`));
		await present("[data-coding-menu] [data-coding-action='pi.coding.hide']");
		assert.deepEqual(page.errors, []);
	});
});
