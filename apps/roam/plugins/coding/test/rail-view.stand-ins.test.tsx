// The rail's views (`rail-view.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`, `rail-dialogs.tsx`) in the coding app on
// page stand-ins (`coding-stand-ins.tsx`), with the exact history moves of each step: a place's Settings from its ⋯ in
// one step; a place's and a session's row dragged as their mentions, with their address (at the Pi's public base once
// known, the page's own while it isn't, the drag never held back); a project's + with Session
// opening the start screen there, Back returning; Search below + New and Inbox in the foot, no headings, each session once,
// sessions, places, Archive and things (on by the rail foot's things switch); + New opens the add sheet at once
// (Recommended first), Back closes it; a place opening with another app: its icon labelled, a click on it leaves the
// coding app for that app in one step, Back returns, a session below it stays in the coding app with no "Open in" in
// its ⋯, its link by id at once and its mark once its own facts are in; a level's sessions all shown, newest first; Pin
// moves a session to the Pinned section on top, out of its level, Unpin moves it back, and without pins the section
// draws nothing; More's rows stay across navigation; Unpin needs no answer from Locate; failed lists and marks
// say so without hiding sessions or the other menu items;
// archiving the shown session opens the one below it in place; a plugin's section, its rows open and
// have their menus, a row menu's Settings opens the Settings face and Back returns; a plugin's thing rows and sessions
// below a folded place have their menus, Hide on a shown override thing with things off; a plugin's thing in a folded
// session linked as the rail knows it; a folded session renamed from its menu; inline edits by double click or keyboard,
// a cold or refused permission, a moved focus, a concurrent rename, an IME and refused writes; a redesign replacing `RailView` with
// `replaces`; a thing's Remove confirmation closed by a demotion that takes its Remove. The rest in a browser on the real server: `rail-view.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Locate, MyMarks, PublicBase, SelectionList } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { mentionPart, WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { SessionMention, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { fireEvent, waitFor } from "@testing-library/dom";
import { agentOf } from "../../../test/agent-stand-in.ts";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { menuClosed, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { dragData } from "../../../test/drag-data.ts";
import { pathTo } from "../../../test/page-tools.ts";
import codingDeepPins from "../../../test/plugins/coding-deep-pins/web.tsx";
import codingPins from "../../../test/plugins/coding-pins/web.tsx";
import codingRailReplaced from "../../../test/plugins/coding-rail-replaced/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { Pinned, PinnedSessions } from "../pins.ts";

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

	it("drags a row with its address at the Pi's public base (desktop)", async () => {
		const origin = "https://pi.relay.test";
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP, publicBase: origin }, context);
		const row = await present(`[data-coding-row='${P3}']`);
		const own = new URL((row as HTMLAnchorElement).href);
		const address = `${origin}${own.pathname}${own.search}`;
		// The origin's answer comes after the rail drew: the drag carries it once it is in.
		await waitFor(() => {
			const data = dragData();
			fireEvent.dragStart(row, { dataTransfer: data });
			assert.equal(data.getData("text/uri-list"), address);
			assert.equal(data.getData("text/plain"), address);
		});
		assert.deepEqual(page.errors, []);
	});

	it("drags a row with the page's own address while the public base isn't known (desktop)", async () => {
		page = await codingStandIns(
			{ address: at([PI]), viewport: DESKTOP, publicBase: "https://pi.relay.test", failHolds: [PublicBase] },
			context,
		);
		const row = await present(`[data-coding-row='${P3}']`);
		const data = dragData();
		fireEvent.dragStart(row, { dataTransfer: data });
		const address = new URL((row as HTMLAnchorElement).href).href;
		assert.ok(address.startsWith(`${location.origin}/`), address);
		assert.equal(data.getData("text/uri-list"), address, "the drag not held back: the page's own address");
		assert.equal(data.getData("text/plain"), address);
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
		it(`draws Search below New and Inbox in the foot, no headings, each session once; the foot's switch shows things (${form})`, async () => {
			page = await codingStandIns(
				{
					address: at([PI, LOOSE]),
					viewport,
					builtIns: ["commands"],
					serve: [piKeysStandIn()],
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
			const actions = `${rail} [data-coding-rail-actions]`;
			const create = await present(`${actions} [data-coding-new]`);
			const more = await present(`${actions} [data-coding-new] + [data-coding-new-more]`);
			const search = await present(`${actions} [data-command-menu-button]`);
			const foot = viewport.phone
				? "[data-coding-drawer] [data-coding-rail-foot]"
				: "[data-coding-sidebar] [data-coding-rail-foot]";
			const inbox = await present(`${foot} [data-coding-inbox-entry]`);
			assert.equal(search.textContent, "Search");
			assert.match(inbox.getAttribute("aria-label") ?? "", /^Inbox/);
			assert.ok(inbox.nextElementSibling?.matches("[data-coding-things-switch]"), "Inbox left of the things switch");
			create.focus();
			for (const next of [more, search]) {
				await page.user.keyboard("{Tab}");
				assert.ok(document.activeElement === next, "Tab follows the displayed order");
			}
			const sections = document.querySelectorAll<HTMLElement>(
				`${rail} [data-coding-browse] > [data-coding-section]`,
			);
			assert.deepEqual(
				Array.from(sections, (section) => section.dataset.codingSection),
				["pi.coding.pinned-section", "pi.coding.places"],
			);
			assert.equal(document.querySelectorAll("[data-coding-inbox-entry]").length, 1);
			await present(`${rail} [data-coding-level='${PI}'] > ul + [data-coding-archive] [data-coding-archive-fold]`);
			assert.ok(document.querySelector(`${rail} [data-coding-search]`) === null);
			assert.ok(document.querySelector(`${rail} [data-coding-pinned-label]`) === null, "no label without pins");
			assert.ok(document.querySelector(`${rail} h3`) === null, "no headings");
			// The session once (no Active repeating it), before the place.
			assert.equal(document.querySelectorAll(`${rail} [data-coding-row='${LOOSE}']`).length, 1);
			assert.deepEqual(itemsAt(PI), [LOOSE, P3]);
			// All things (the rail foot's switch): Pi's own things after its sessions and places.
			await page.user.click(await present(`${foot} [data-coding-things-switch='content']`));
			await present(`${foot} [data-coding-things-switch='all']`);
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

		it(`lists the recommended kinds and New Thing… in + New's ⋯; New Thing… opens the add sheet, Back closes it (${form})`, async () => {
			const start = at([PI]);
			page = await codingStandIns({ address: start, viewport }, context);
			await openRail(page, viewport);
			await page.user.click(await present(`[data-coding-rail='${PI}'] > div [data-coding-new-more]`));
			await present("[data-coding-new-menu] [data-coding-new-entry='any']");
			// Recommended at Pi in the coding app, as the reader may make them, then New Thing… last.
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-coding-new-menu] [data-coding-new-entry]")].map(
					(e) => e.dataset.codingNewEntry,
				),
				["pi.sessions.session", "pi.coding.project", "any"],
			);
			// A session and a project by their own words, which a language can make agree with the noun.
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-coding-new-menu] [data-coding-new-entry]")].map((e) =>
					e.textContent?.trim(),
				),
				["New session", "New project…", "New thing…"],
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
const BOARD = ids.view("roam-test-app.global");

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
		await page.user.click(await present(`[data-coding-item='${below}'] [data-coding-more]`));
		await present("[data-coding-action='pi.coding.rename']");
		assert.ok(document.querySelector("[data-coding-action='pi.coding.open-in']") === null, "no Open in");
		assert.deepEqual(page.errors, []);
	});
});

describe("inline rename in the rail", () => {
	const session = `[data-coding-row='${LOOSE}']`;
	const project = `[data-coding-row='${P3}']`;
	const field = "[data-coding-rename]";
	const writes = () => page!.log.calls.filter(({ method }) => method === "setName" || method === "renameThing");

	for (const outcome of ["granted", "refused", "left"] as const) {
		it(`a double click opens the session at once but waits for its own Rename (${outcome})`, async () => {
			page = await codingStandIns({ address: at([PI]), viewport: DESKTOP }, context);
			const link = await present(session);
			const other = await present(project);
			if (outcome === "refused") page.behavior.setTicks(LOOSE, []);
			const { frames } = page;
			const before = page.log.moves.length;
			frames.gate(LOOSE);
			try {
				await page.user.dblClick(link);
				await present(`${session}[aria-busy='true']`);
				assert.ok(document.querySelector(field) === null, "no field before permission");
				assert.equal(page.log.moves[before]?.kind, "push");
				if (outcome === "left") other.focus();
			} finally {
				frames.release();
			}
			await present(`[data-coding-session='${LOOSE}']`);
			await present(`${session}:not([aria-busy])`);
			assert.deepEqual(
				page.log.moves.slice(before).map(({ kind }) => kind),
				["push", "replace"],
			);
			if (outcome === "granted") {
				const input = await present(field);
				assert.ok(input instanceof HTMLInputElement && document.activeElement === input);
				assert.equal(input.value.slice(input.selectionStart!, input.selectionEnd!), "Loose ends");
				await page.user.keyboard("Not saved{Escape}");
				assert.ok(document.activeElement === link, "Escape returns to the row");
			} else {
				assert.ok(document.querySelector(field) === null);
				if (outcome === "left") assert.ok(document.activeElement === other);
			}
			assert.deepEqual(writes(), []);
			assert.deepEqual(page.errors, []);
		});
	}

	it("the keyboard menu edits a place opening in another app without navigating; IME keys leave its field alone", async () => {
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: TEST_APP,
				p3OpensWith: { kind: "app", app: BOARD },
			},
			context,
		);
		await present(`${project} [data-coding-opens-in]`);
		const link = await present(project);
		link.focus();
		await page.user.keyboard("{ContextMenu}");
		const rename = await present("[data-coding-menu] [data-coding-action='pi.coding.rename']");
		rename.focus();
		await page.user.keyboard("{Enter}");
		const input = await present(`[data-coding-item='${P3}'] ${field}:focus`);
		await page.user.keyboard("New name");
		for (const key of ["Enter", "Escape"]) {
			assert.ok(fireEvent.keyDown(input, { key, isComposing: true }));
			assert.ok(fireEvent.keyDown(input, { key, keyCode: 229 }));
		}
		assert.ok(fireEvent.keyDown(input, { key: "F10", code: "F10", shiftKey: true }), "native keyboard menu");
		assert.ok(fireEvent.contextMenu(input), "native text menu");
		const shortcuts: string[] = [];
		const pressed = (event: KeyboardEvent) => {
			if (event.ctrlKey && !event.defaultPrevented) shortcuts.push(event.key);
		};
		document.body.addEventListener("keydown", pressed);
		try {
			fireEvent.keyDown(input, { key: "k", ctrlKey: true });
		} finally {
			document.body.removeEventListener("keydown", pressed);
		}
		assert.deepEqual(shortcuts, ["k"], "global shortcuts still bubble");
		assert.ok(document.activeElement === input);
		await page.user.keyboard("{Escape}");
		assert.ok(document.activeElement === link);
		assert.equal(page.history.url, at([PI]));
		assert.deepEqual(writes(), []);
		assert.deepEqual(page.errors, []);
	});

	it("a live rename cannot turn an untouched draft into a write; blank and unchanged names also save nothing", async () => {
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP }, context);
		const link = await present(project);
		await page.user.dblClick(link);
		await present(field);
		page.behavior.rename(P3, "Changed elsewhere");
		await waitFor(() => assert.equal(link.textContent, "Changed elsewhere"));
		await page.user.keyboard("{Enter}");
		for (const value of ["   ", " Changed elsewhere "]) {
			await page.user.dblClick(link);
			await present(field);
			await page.user.keyboard(`${value}{Enter}`);
			assert.ok(document.activeElement === link);
		}
		assert.deepEqual(writes(), []);
		assert.deepEqual(page.errors, []);
	});

	it("Enter then blur writes once, leaves focus elsewhere and keeps a refused draft and its error for correction", async () => {
		const answer = Promise.withResolvers<null>();
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				answers: ({ method }) =>
					method === "setName" ? (writes().length === 1 ? answer.promise : null) : undefined,
			},
			context,
		);
		const link = await present(project);
		const other = await present(session);
		await page.user.dblClick(link);
		const input = await present(field);
		assert.ok(input instanceof HTMLInputElement);
		await page.user.keyboard("  Proposed  {Enter}{Enter}");
		await waitFor(() => assert.equal(writes().length, 1));
		assert.ok(input.readOnly);
		other.focus();
		answer.reject(new Error("Name refused"));
		const alert = await present(`[data-coding-item='${P3}'] [role=alert]`);
		assert.ok(document.activeElement === other);
		assert.equal(input.value, "  Proposed  ");
		assert.equal(input.getAttribute("aria-invalid"), "true");
		assert.ok(document.getElementById(input.getAttribute("aria-describedby")!)?.contains(alert));
		assert.equal(alert.textContent, "That didn't work: Name refused");
		await page.user.clear(input);
		await page.user.keyboard("  Corrected  ");
		other.focus();
		await waitFor(() => assert.ok(!input.isConnected));
		assert.ok(document.activeElement === other);
		assert.deepEqual(
			writes().map(({ args }) => args),
			[{ name: "Proposed" }, { name: "Corrected" }],
		);
		assert.deepEqual(page.errors, []);
	});

	it("a local thing uses its menu's renameThing; a late success does not take focus back", async () => {
		const answer = Promise.withResolvers<null>();
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				thingsInPi: [{ thing: tools, kind: CodingToolsKind.name, name: "Tools", ticks: ["read"] }],
				answers: ({ method }) => (method === "renameThing" ? answer.promise : undefined),
			},
			context,
		);
		await page.user.click(await present("[data-coding-things-switch='content']"));
		await page.user.dblClick(await present(`[data-coding-thing='${tools}']`));
		const input = await present(field);
		await page.user.keyboard("New tools{Enter}");
		await waitFor(() => assert.equal(writes().length, 1));
		const other = await present(session);
		other.focus();
		answer.resolve(null);
		await waitFor(() => assert.ok(!input.isConnected));
		assert.ok(document.activeElement === other);
		assert.deepEqual(
			writes().map(({ params, args }) => ({ params, args })),
			[{ params: { workspace: PI }, args: { thing: tools, name: "New tools" } }],
		);
		assert.deepEqual(page.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`leaves touch and modified clicks to the link (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await codingStandIns({ address: at([PI]), viewport }, context);
			await openRail(page, viewport);
			const link = await present(project);
			// Observe clicks after React, before the document follows the link or the browser opens another tab.
			const prevented: boolean[] = [];
			const observe = (event: MouseEvent) => {
				prevented.push(event.defaultPrevented);
				event.preventDefault();
			};
			document.body.addEventListener("click", observe);
			try {
				for (const pointerType of ["touch", "mouse"]) {
					for (const detail of [1, 2]) {
						fireEvent.pointerDown(link, { pointerType });
						fireEvent.click(link, { detail, ctrlKey: pointerType === "mouse" && !viewport.phone });
					}
				}
			} finally {
				document.body.removeEventListener("click", observe);
			}
			assert.deepEqual(prevented, [false, false, false, false]);
			assert.ok(document.querySelector(field) === null);
			assert.deepEqual(page.errors, []);
		});
	}
});

/** Six sessions in Pi, newest first, after which Loose ends (never touched) is the oldest. */
const NEWER = [1, 2, 3, 4, 5, 6].map((n) => ids.session(`s${n}`));

/** Pi's own items in order, by id. */
const linesAtPi = () =>
	[...document.querySelectorAll<HTMLElement>(`[data-coding-level='${PI}'] [data-coding-item]`)]
		.filter((e) => e.parentElement?.closest<HTMLElement>("[data-coding-level]")?.dataset.codingLevel === PI)
		.map((e) => e.dataset.codingItem);

/** Every mark the page wrote, in order. */
function markWrites(on: PageStandIns) {
	return on.log.calls.flatMap(({ contract, method, args }) =>
		contract === MyMarks.name && method === "set" ? [args] : [],
	);
}

describe("the rail's Pinned section", () => {
	it("shows the failed list under Pinned and leaves every session in its level", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		page.behavior.failHolds(SelectionList, "Pinned list down.");
		page.behavior.setMark(LOOSE, Pinned.name, true);
		page.behavior.setMark(DEPLOY_FIX, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [LOOSE, DEPLOY_FIX]);
		const error = await present("[data-coding-pinned] [data-error-line]");
		assert.match(error.textContent, /Pinned list down\./, "the failed list says why");
		assert.equal((await present("[data-coding-pinned-label]")).textContent, "Pinned");
		await present(`[data-coding-item='${DEPLOY_FIX}']`);
		assert.deepEqual(itemsAt(PI), [LOOSE, P3], "the root keeps its sessions");
		assert.deepEqual(itemsAt(P3), [DEPLOY_FIX], "the project keeps its sessions");
		assert.deepEqual(page.errors, []);
	});

	it("shows failed marks in the menu without losing its other actions", async () => {
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP }, context);
		page.behavior.failHolds(MyMarks, "Marks down.");
		await page.user.click(await present(`[data-coding-item='${LOOSE}'] [data-coding-more]`));
		const error = await present("[data-coding-menu] [data-error-line]");
		assert.match(error.textContent, /Marks down\./, "failed marks say why in the menu");
		await present("[data-coding-menu] [data-coding-action='pi.coding.rename']");
		assert.ok(document.querySelector("[data-coding-action='pi.coding.pin']") === null, "no Pin without marks");
		assert.deepEqual(page.errors, []);
	});

	it("offers Unpin even when Locate fails and focuses the known parent", async () => {
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP }, context);
		await present(`[data-coding-row='${P3}']`);
		page.behavior.failHolds(Locate, "Locate down.");
		page.behavior.setMark(DEPLOY_FIX, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [DEPLOY_FIX]);
		await page.user.click(await present("[data-coding-pinned] [data-coding-more]"));
		const action = await present("[data-coding-menu] :is([data-coding-action='pi.coding.unpin'], [data-error-line])");
		assert.equal(action.dataset.codingAction, "pi.coding.unpin", "Locate failure does not replace Unpin");
		await page.user.click(action);
		page.behavior.setRows(PinnedSessions, PI, []);
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-pinned-item='${DEPLOY_FIX}']`) === null));
		assert.equal(document.activeElement?.getAttribute("data-coding-row"), P3, "focus the nearest visible place");
		assert.deepEqual(page.errors, []);
	});

	it("runs Unpin while Locate is still pending", async () => {
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP }, context);
		page.behavior.setMark(LOOSE, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [LOOSE]);
		const more = await present("[data-coding-pinned] [data-coding-more]");
		const { frames } = page;
		frames.gate(Locate.name);
		try {
			await page.user.click(more);
			await waitFor(() => assert.ok(frames.held().some((f) => f.kind === "hold" && f.contract === Locate.name)));
			await present("[data-coding-menu] [data-coding-action='pi.coding.rename']");
			const unpin = document.querySelector<HTMLElement>("[data-coding-menu] [data-coding-action='pi.coding.unpin']");
			assert.ok(unpin, "Unpin available before Locate answers");
			// The gate holds every later frame too. The call must be queued before we let Locate answer.
			const before = frames.held().length;
			await page.user.click(unpin);
			await waitFor(() => assert.ok(frames.held().some((f, i) => i >= before && f.kind === "call")));
		} finally {
			frames.release();
		}
		await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") === null, "the menu closed"));
		assert.deepEqual(markWrites(page), [{ workspace: LOOSE, row: LOOSE, mark: Pinned.name, value: false }]);
		assert.deepEqual(page.errors, []);
	});

	it("offers neither Pin nor Unpin on marked or unmarked sessions when the root refuses the list", async () => {
		const marked = ids.session("marked");
		page = await codingStandIns(
			{ address: at([PI, LOOSE]), viewport: DESKTOP, inPi: [sessionPlace(marked, "Marked")] },
			context,
		);
		page.behavior.setMark(marked, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [marked]);
		await present(`[data-coding-pinned-item='${marked}']`);
		page.behavior.setTicks(LOOSE, ["rename"]);
		page.behavior.setTicks(marked, ["rename"]);
		page.behavior.setTicks(PI, "inert");
		await waitFor(() => assert.ok(document.querySelector("[data-coding-pinned]") === null, "list refused"));
		for (const session of [LOOSE, marked]) {
			await page.user.click(await present(`[data-coding-item='${session}'] [data-coding-more]`));
			await present("[data-coding-menu] [data-coding-action='pi.coding.rename']");
			assert.ok(document.querySelector("[data-coding-action='pi.coding.pin']") === null, "no Pin at an inert root");
			assert.ok(
				document.querySelector("[data-coding-action='pi.coding.unpin']") === null,
				"no Unpin at an inert root",
			);
			await page.user.keyboard("{Escape}");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") === null));
		}
		assert.deepEqual(page.errors, []);
	});

	it("opens a pinned session without unfolding its project (phone)", async () => {
		page = await codingStandIns({ address: at([PI, LOOSE]), viewport: PHONE }, context);
		page.behavior.setMark(DEPLOY_FIX, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [DEPLOY_FIX]);
		await openRail(page, PHONE);
		const fold = `[data-coding-fold='${P3}']`;
		await present(`${fold}[aria-expanded=false]`);
		await page.user.click(await present(`[data-coding-pinned] [data-coding-row='${DEPLOY_FIX}']`));
		await present(`[data-coding-session='${DEPLOY_FIX}']`);
		await openRail(page, PHONE);
		assert.equal((await present(fold)).getAttribute("aria-expanded"), "false", "Pinned opens no level of its path");
		await page.user.click(await present("[data-coding-pinned] [data-coding-more]"));
		await present("[data-coding-menu-sheet] [data-coding-action='pi.coding.unpin']");
		assert.deepEqual(page.errors, []);
	});

	it("folds a pinned session by what it holds, as a tree row: a document with content shown, nothing else (desktop)", async () => {
		const notes = {
			thing: ids.thing("notes", DocumentKind),
			kind: DocumentKind.name,
			name: "Notes",
			ticks: ["read"],
		};
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				builtIns: ["markdown-documents"],
				thingsInDeployFix: [notes],
			},
			context,
		);
		page.behavior.setMark(DEPLOY_FIX, Pinned.name, true);
		page.behavior.setMark(LOOSE, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [DEPLOY_FIX, LOOSE]);
		await present(`[data-coding-pinned] [data-coding-row='${LOOSE}']`);
		// Content shown (the switch's first value): Deploy fix holds a document, Loose ends only its agent.
		await page.user.click(await present(`[data-coding-pinned] [data-coding-fold='${DEPLOY_FIX}']`));
		await present(`[data-coding-pinned] [data-coding-thing='${notes.thing}']`);
		assert.ok(
			document.querySelector(`[data-coding-pinned] [data-coding-fold='${LOOSE}']`) === null,
			"a pinned session holding nothing shown has no fold",
		);
		assert.deepEqual(page.errors, []);
	});

	for (const nested of [false, true]) {
		it(`Unpin focuses the folded ${nested ? "ancestor" : "parent"} without opening it (desktop)`, async () => {
			const deep = ids.session("deep");
			const session = nested ? deep : DEPLOY_FIX;
			const inP3 = [
				{
					workspace: ids.workspace("folder"),
					name: "Folder",
					kind: Place.name,
					children: [sessionPlace(deep, "Deep")],
				},
			];
			page = await codingStandIns({ address: at([PI, LOOSE]), viewport: DESKTOP, inP3 }, context);
			page.behavior.setMark(session, Pinned.name, true);
			page.behavior.setRows(PinnedSessions, PI, [session]);
			if (!nested) {
				await page.user.click(await present(`[data-coding-pinned] [data-coding-row='${session}']`));
				await present(`[data-coding-session='${session}']`);
			}
			await page.user.click(await present("[data-coding-pinned] [data-coding-more]"));
			await page.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.unpin']"));
			page.behavior.setRows(PinnedSessions, PI, []);
			await waitFor(() => assert.ok(document.querySelector(`[data-coding-pinned-item='${session}']`) === null));
			assert.equal(
				document.activeElement?.getAttribute("data-coding-row") ?? document.activeElement?.tagName,
				P3,
				"focus the nearest visible place",
			);
			assert.equal((await present(`[data-coding-fold='${P3}']`)).getAttribute("aria-expanded"), "false");
			assert.deepEqual(page.errors, []);
		});
	}

	it("keeps a pin in its level until More draws it, then in Pinned across navigation", async () => {
		const pins = Array.from({ length: 50 }, (_, i) => ids.session(`pin-${i}`));
		const inP3 = pins.map((session) => sessionPlace(session, session));
		page = await codingStandIns({ address: at([PI, LOOSE]), viewport: DESKTOP, inP3 }, context);
		page.behavior.setMark(LOOSE, Pinned.name, true);
		page.behavior.setRows(PinnedSessions, PI, [...pins, LOOSE]);
		const more = await present("[data-coding-pinned] button:not([data-coding-more])");
		assert.deepEqual(itemsAt(PI), [LOOSE, P3], "an unlisted pin stays in its level");
		await page.user.click(more);
		await present(`[data-coding-pinned-item='${LOOSE}']`);
		assert.deepEqual(itemsAt(PI), [P3], "only a listed pin leaves its level");
		const { frames } = page;
		const lists = () =>
			frames
				.holds()
				.filter(
					({ contract, params }) =>
						contract === SelectionList.name && JSON.parse(params).selection === PinnedSessions.name,
				).length;
		const before = lists();
		assert.equal(before, 1);
		await page.user.click(await present(`[data-coding-pinned] [data-coding-row='${pins[0]}']`));
		await present(`[data-coding-session='${pins[0]}']`);
		assert.ok(document.querySelector(`[data-coding-pinned-item='${LOOSE}']`) !== null, "More's row stays in Pinned");
		assert.deepEqual(itemsAt(PI), [P3], "the extra pin stays out of its level");
		assert.equal(lists(), before, "navigation opens no new Pinned list");
		assert.deepEqual(page.errors, []);
	});

	it("moves one row and its focus between its level and Pinned (desktop)", async () => {
		page = await codingStandIns({ address: at([PI, LOOSE]), viewport: DESKTOP }, context);
		const pinned = "[data-coding-sidebar] [data-coding-pinned]";
		const item = `${pinned} [data-coding-pinned-item='${LOOSE}']`;
		const mark = { workspace: LOOSE, row: LOOSE, mark: Pinned.name };
		const pick = async (row: string, action: string) => {
			await page!.user.click(await present(`${row} [data-coding-more]`));
			await present(`[data-coding-menu] [data-coding-action='${action}']`);
			const first = await present("[data-coding-menu] [data-coding-action]");
			assert.equal(first.dataset.codingAction, action, `${action} first in the menu`);
			await page!.user.click(first);
			await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") === null, "the menu closed"));
		};
		await pick(`[data-coding-places] [data-coding-item='${LOOSE}']`, "pi.coding.pin");
		assert.deepEqual(markWrites(page), [{ ...mark, value: true }]);
		assert.deepEqual(itemsAt(PI), [LOOSE, P3], "still in its level until the Selection lists it");
		// The server's Selection lists it once pinned.
		page.behavior.setRows(PinnedSessions, PI, [LOOSE]);
		await present(item);
		assert.equal(document.querySelector(`${pinned} [data-coding-pinned-label]`)?.textContent, "Pinned");
		const first = document.querySelector("[data-coding-sidebar] :is([data-coding-pinned], [data-coding-places])");
		assert.ok(first?.matches("[data-coding-pinned]"), "Pinned on top, above the tree");
		await waitFor(() => assert.deepEqual(itemsAt(PI), [P3], "a pinned session isn't repeated in its level"));
		assert.equal(
			document.querySelectorAll(`[data-coding-sidebar] [data-coding-row='${LOOSE}'][data-active]`).length,
			1,
			"the shown session selected in its one row",
		);
		assert.ok(document.activeElement?.matches(`${item} [data-coding-row]`), "Pin focuses the moved row");
		await pick(item, "pi.coding.unpin");
		assert.deepEqual(markWrites(page), [
			{ ...mark, value: true },
			{ ...mark, value: false },
		]);
		assert.deepEqual(itemsAt(PI), [P3], "the mark alone never puts the row in both sections");
		page.behavior.setRows(PinnedSessions, PI, []);
		await waitFor(() => assert.deepEqual(itemsAt(PI), [LOOSE, P3], "unpinned: back in its level"));
		assert.ok(
			document.activeElement?.matches(`[data-coding-places] [data-coding-row='${LOOSE}']`),
			"Unpin focuses the row in its level",
		);
		await waitFor(() => assert.ok(document.querySelector(item) === null, "unpinned: its row gone"));
		assert.ok(document.querySelector(pinned) === null, "the Pinned section draws nothing without pins");
		assert.deepEqual(page.errors, []);
	});
});

describe("a place whose sessions all show in Pinned", () => {
	it("says how many show there, in its empty note's place; unpinned, its session is back (desktop)", async () => {
		page = await codingStandIns({ address: at([PI, P3]), viewport: DESKTOP }, context);
		const level = `[data-coding-sidebar] [data-coding-level='${P3}']`;
		await page.user.click(await present(`${level} [data-coding-item='${DEPLOY_FIX}'] [data-coding-more]`));
		await page.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.pin']"));
		page.behavior.setRows(PinnedSessions, PI, [DEPLOY_FIX]);
		await present(`[data-coding-pinned-item='${DEPLOY_FIX}']`);
		await waitFor(() => assert.ok(document.querySelector(`${level} [data-coding-item]`) === null, "left to Pinned"));
		assert.equal(
			document.querySelector(`${level} [data-coding-pinned-note]`)?.textContent,
			"1 session in Pinned",
			"a level whose sessions all show in Pinned says so",
		);
		assert.ok(document.querySelector(`${level} [data-coding-empty-note]`) === null, "not Nothing here yet");
		await page.user.click(await present(`[data-coding-pinned-item='${DEPLOY_FIX}'] [data-coding-more]`));
		await page.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.unpin']"));
		page.behavior.setRows(PinnedSessions, PI, []);
		await present(`${level} [data-coding-item='${DEPLOY_FIX}']`);
		assert.ok(document.querySelector(`${level} [data-coding-pinned-note]`) === null, "back: no note");
		assert.deepEqual(page.errors, []);
	});
});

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

	// Mario, 2026-12-18: on a phone the neighbour opened under the drawer, then its close went back to the archived one.
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`archiving the shown one opens its place's start composer in its place; another's archive moves nothing (${form})`, async () => {
			const inPi = NEWER.map((session, i) => ({
				...sessionPlace(session, `S${i + 1}`),
				facts: { touchedAt: ids.epochMs(100 - i) },
			}));
			page = await codingStandIns(
				{
					address: at([PI, NEWER[1]!]),
					viewport,
					inPi,
					answers: (call) => (call.method === "archiveWorkspace" ? { archived: true } : undefined),
				},
				context,
			);
			const menu = viewport.phone ? "[data-coding-menu-sheet]" : "[data-coding-menu]";
			const archive = async (session: string) => {
				await page!.user.click(await present(`[data-coding-item='${session}'] [data-coding-more]`));
				await page!.user.click(await present(`${menu} [data-coding-action='pi.coding.archive']`));
				await waitFor(() => assert.ok(document.querySelector(menu) === null, "the menu closed"));
			};
			await present(`[data-coding-session='${NEWER[1]}']`);
			await openRail(page, viewport);
			const before = page.log.moves.length;
			await archive(NEWER[4]!);
			page.behavior.removeChild(NEWER[4]!);
			await waitFor(() =>
				assert.equal(
					document.activeElement?.getAttribute("data-coding-row"),
					NEWER[5],
					"Archive focuses the neighbour",
				),
			);
			assert.equal(page.log.moves.length, before, "not the shown one: no move");
			await archive(NEWER[1]!);
			await waitFor(() => assert.equal(page!.history.url, at([PI])));
			page.behavior.removeChild(NEWER[1]!);
			await present("[data-coding-start-composer]");
			assert.ok(document.querySelector("[data-coding-session]") === null, "no session shows");
			if (viewport.phone)
				await waitFor(() =>
					assert.ok(document.querySelector("[data-coding-drawer]") === null, "the drawer closed"),
				);
			const behind = page.history.urls().slice(0, page.history.index + 1);
			assert.ok(!behind.includes(at([PI, NEWER[1]!])), "Back never returns to it");
			assert.ok(
				page.log.moves.slice(before).every((move) => move.kind !== "push"),
				"no history step",
			);
			assert.ok(
				page.log.moves.slice(before).every((move) => move.to !== at([PI, NEWER[2]!])),
				"never the neighbour",
			);
			assert.deepEqual(page.errors, []);
		});
	}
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
	it("focuses Pinned and Places, not a plugin's copy of the session (desktop)", async () => {
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [
					{ name: "coding-rail-replaced", facet: codingRailReplaced },
					{ name: "coding-pins", facet: codingPins },
				],
			},
			context,
		);
		const session = `[data-coding-row='${LOOSE}']`;
		const tree = `[data-test-my-rail] [data-coding-places]`;
		const pinned = "[data-test-my-rail] [data-coding-pinned]";
		await present(`[data-test-root-sessions] ${session}`);
		await page.user.click(await present(`${tree} [data-coding-item='${LOOSE}'] [data-coding-more]`));
		await page.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.pin']"));
		page.behavior.setRows(PinnedSessions, PI, [LOOSE]);
		await present(`${pinned} ${session}`);
		assert.ok(document.activeElement?.matches(`${pinned} ${session}`), "Pin focuses Pinned in a replacement");
		await page.user.click(await present(`${pinned} [data-coding-more]`));
		await page.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.unpin']"));
		page.behavior.setRows(PinnedSessions, PI, []);
		await present(`${tree} ${session}`);
		assert.ok(document.activeElement?.matches(`${tree} ${session}`), "Unpin skips the plugin's copy");
		assert.deepEqual(page.errors, []);
	});

	it("replaces RailView through Components with replaces, the sections drawn over the model (desktop)", async () => {
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [{ name: "coding-rail-replaced", facet: codingRailReplaced }],
			},
			context,
		);
		const rail = `[data-test-my-rail='${PI}']`;
		await present(`${rail} [data-coding-places] [data-coding-archive]`);
		await present(`${rail} > [data-test-my-section="pi.coding.search"]`);
		await present(`${rail} > [data-test-my-section="pi.coding.places"]`);
		assert.ok(document.querySelector("[data-coding-rail]") === null, "the built-in rail replaced");
		assert.deepEqual(page.errors, []);
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`a plugin's section in the rail (${form})`, () => {
		it("places a contributed action by order in the header and keeps it mounted while searching", async () => {
			page = await codingStandIns(
				{
					address: at([PI]),
					viewport,
					builtIns: ["commands"],
					serve: [piKeysStandIn()],
					facets: [{ name: "coding-pins", facet: codingPins }],
				},
				context,
			);
			await openRail(page, viewport);
			const header = "[data-coding-rail-actions]";
			const search = await present(`${header} [data-command-menu-button]`);
			const extra = `[data-test-root-action='${PI}']`;
			const action = await present(`${header} [data-command-menu-button] + ${extra}`);
			assert.equal(document.querySelectorAll(extra).length, 1, "no second copy among the groups");
			await page.user.click(action);
			await present("[data-coding-things-switch='all']");
			await page.user.click(search);
			await present("[data-command-menu] input");
			assert.ok(document.querySelector(extra) === action, "search keeps header actions mounted");
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			if (viewport.phone) await openRail(page, viewport);
			assert.ok(document.querySelector(extra) === action && !action.closest("[hidden]"));
			assert.deepEqual(page.errors, []);
		});

		it(`draws its rows: they open and have menus; a menu's Settings opens Settings, Back returns (${form})`, async () => {
			page = await codingStandIns(
				{ address: at([PI, P3]), viewport, facets: [{ name: "coding-pins", facet: codingPins }] },
				context,
			);
			const rail = viewport.phone ? "[data-coding-drawer]" : "[data-coding-sidebar]";
			// The rail stays mounted (the phone's drawer keeps it while closed): the section holds with the drawer never
			// opened.
			await waitFor(() =>
				assert.ok((window as { rootSessionsHeld?: number }).rootSessionsHeld !== undefined, "held"),
			);
			await openRail(page, viewport);
			await page.user.click(await present(`${rail} [data-test-root-sessions] [data-coding-row='${LOOSE}']`));
			await present(`[data-coding-session='${LOOSE}']`);
			// The plugin's row has the row menu.
			await openRail(page, viewport);
			await page.user.click(await present(`${rail} [data-test-root-sessions] [data-coding-more]`));
			await present("[data-coding-action='pi.coding.rename']");
			// Closed again: Escape on a desktop's menu; on a phone Back closes its sheet and the drawer (one entry for the
			// stack of sheets).
			if (viewport.phone) page.back();
			else await page.user.keyboard("{Escape}");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-action]") === null, "the menu closed"));
			if (viewport.phone)
				await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer] [data-coding-rail]") === null));
			// Its row menu's Settings opens the tab; Back returns.
			const here = page.history.url;
			await openRail(page, viewport);
			await page.user.click(await present(`${rail} [data-test-root-sessions] [data-coding-more]`));
			await page.user.click(await present("[data-coding-action='pi.coding.settings']"));
			await present('[data-coding-session-settings="things"]');
			page.back();
			await waitFor(() => assert.equal(page!.history.url, here, "Back returns to the session"));
			await present('[data-coding-area="transcript"]');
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
						{ thing: ids.thing("plan"), kind: ids.kind("roam-test.plain"), name: "Plan", ticks: ["read"] },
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
			// The name a field in place (the row on a desktop, the sheet's head on a phone): Enter saves.
			const field = await present(viewport.phone ? "[data-things-row-rename]" : "[data-coding-rename]");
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

describe("the rail's dialogs when their item goes", () => {
	it("closes a thing's Remove confirmation once a demotion takes its Remove (desktop)", async () => {
		const plan = ids.thing("plan", CodingToolsKind);
		const living = (places: boolean) => ({
			thing: plan,
			kind: CodingToolsKind.name,
			name: "Plan",
			ticks: ["read"],
			places,
		});
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [{ name: "coding-deep-pins", facet: codingDeepPins }],
				kinds: [CodingToolsKind],
				thingsInP3: [living(true)],
			},
			context,
		);
		const row = `[data-test-deep-things='place'] [data-test-pin-kind='${CodingToolsKind.name}'][data-test-pin-from='here']`;
		await page.user.click(await present(`${row} [data-coding-more]`));
		await page.user.click(await present("[data-coding-menu] [data-coding-action='pi.coding.remove']"));
		await present("[data-coding-confirm]");
		page.behavior.setThings(P3, [living(false)]);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-coding-confirm]") === null, "the confirmation closed"),
		);
		assert.deepEqual(page.errors, []);
	});
});
