// The rail's views (`rail-view.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`, `rail-dialogs.tsx`) in the coding app on its
// server (`codingPage`), with the exact history moves of each step: a place's Settings from its ⋯ in one step; a row's
// name in a tooltip while it is clipped; a place's and a session's row dragged as their mentions, with their address
// (at the Pi's public base once known, the page's own while it isn't, the drag never held back); a project's New… with
// Session opening the start screen there, Back returning; Search below + New and Inbox in the foot, no headings, each
// session once, sessions, places and things (on by the rail foot's things switch), then Archive; + New opens the start
// screen, its ⋯ the add sheet, Back closing it; a place opening with another app: its icon labelled, a click on it
// leaves the coding app for that app in one step, Back returns, a session below it stays in the coding app with no
// "Open in" in its ⋯, its link by id at once and its mark once its own facts are in; a level's sessions all shown,
// newest first; archiving the shown session opens its place's start composer in place; a plugin's section, its rows
// open and have their menus, a row menu's Settings opens the Settings face and Back returns; a plugin's thing rows and
// sessions below a folded place have their menus, Hide on a shown override thing with things off; a plugin's thing in a
// folded session linked as the rail knows it; a folded session renamed from its menu; a redesign replacing `RailView`
// with `replaces`; a thing's Remove confirmation closed by a demotion that takes its Remove. A rename in the row:
// `rail-rename.test.tsx`; Pinned: `rail-pinned.test.tsx`; the whole page: `rail-view.test.ts` (ERNDL-1768).
// roam-test: plugins test/plugins/relay-address

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PublicBase,
	RequestInbox,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { mentionPart, WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { AgentKind, SessionMention, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, Place } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { at, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { menuClosed } from "../../../test/command-menu.ts";
import codingDeepPins from "../../../test/plugins/coding-deep-pins/web.tsx";
import codingPins from "../../../test/plugins/coding-pins/web.tsx";
import codingRailReplaced from "../../../test/plugins/coding-rail-replaced/web.tsx";
import { RELAY_BASE, RelayAddress } from "../../../test/plugins/relay-address/contract.ts";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { absent, back, entries, gone, here, present } from "../../../test/world-page.tsx";
import { itemsAt, openRail, pieceAt } from "./rail-page.tsx";

/** The coding app at Pi. */
const atPi = () => codingPage({}, ({ pi }) => ({ address: at([pi]) }));

const PINS = [{ name: "coding-pins", facet: codingPins }];
const DEEP_PINS = [{ name: "coding-deep-pins", facet: codingDeepPins }];
const REDESIGNED = [{ name: "coding-rail-replaced", facet: codingRailReplaced }];
const row = (workspace: WorkspaceId) => `[data-coding-row='${workspace}']`;
const more = (workspace: WorkspaceId) => `[data-coding-item='${workspace}'] [data-coding-more]`;
const action = (name: string) => `[data-coding-action='pi.coding.${name}']`;
/** What a drag of `selector`'s row by the mouse carries, read as it starts; the browser's own drag goes no further. */
async function dragged<T>(page: ComponentPage, selector: string, read: (data: DataTransfer) => T): Promise<T> {
	const link = await present(selector);
	const started = new Promise<T>((resolve) => {
		const starts = (event: DragEvent) => {
			resolve(read(event.dataTransfer!));
			event.preventDefault();
		};
		window.addEventListener("dragstart", starts, { once: true });
	});
	const { left, top, width, height } = link.getBoundingClientRect();
	const from = { x: left + width / 2, y: top + height / 2 };
	await page.user.mouse.move(from);
	await page.user.mouse.down();
	await page.user.mouse.move({ x: from.x, y: from.y + 20 });
	const carried = await started;
	// Off the row: a release on it would be a click.
	await page.user.mouse.move({ x: innerWidth - 5, y: innerHeight - 5 });
	await page.user.mouse.up();
	return carried;
}
const addressIn = (data: DataTransfer) => [data.getData("text/uri-list"), data.getData("text/plain")];

/** The relay's address of this Pi turned on: its public base. */
async function relayed({ host }: ComponentPage): Promise<void> {
	const relay = await host.get(RelayAddress, {}, context);
	await relay.turn({ on: true }, context);
	relay.release();
}

describe("the rail", () => {
	it("opens a place's Settings from its ⋯ in one step", async () => {
		const { page, pi, p3 } = await atPi();
		await page.user.click(await present(more(p3)));
		const settings = await present(action("settings"));
		const before = page.moves.length;
		await page.user.click(settings);
		await waitFor(() => assert.equal(here(), pieceAt([pi, p3], "/-/~settings")));
		assert.deepEqual(
			page.moves.slice(before),
			[
				{ kind: "push", to: `/at/w/${p3}/settings?from=pi.coding.app` },
				{ kind: "replace", to: pieceAt([pi, p3], "/-/~settings") },
			],
			"Settings opens in one step: its arrival address pushed, then replaced by the full address",
		);
	});

	it("names a row whole in its link's tooltip only while its name is clipped", async () => {
		const { page, loose, p3 } = await atPi();
		const link = await present(row(loose));
		const name = () => link.querySelector<HTMLElement>("[data-coding-row-name]")!;
		const long = "A session's name that is longer than any sidebar is wide, however it is drawn";
		await page.things.renameWorkspace({ workspace: loose, name: long });
		await waitFor(() => assert.equal(name().textContent, long));
		assert.ok(name().scrollWidth > name().clientWidth, "clipped");
		await page.user.hover(link);
		await waitFor(() => assert.equal(link.title, long));
		await page.user.hover(await present(row(p3)));
		await page.things.renameWorkspace({ workspace: loose, name: "Short" });
		await waitFor(() => assert.equal(name().textContent, "Short"));
		assert.ok(name().scrollWidth <= name().clientWidth, "whole");
		await page.user.hover(link);
		await waitFor(() => assert.equal(link.hasAttribute("title"), false));
	});

	it("drags a place's row as its workspace mention, a session's as its session mention, with the row's address", async () => {
		const { page, p3, loose } = await codingPage({ builtIns: ["sessions"] }, ({ pi }) => ({ address: at([pi]) }));
		const link = await present(row(p3));
		await page.loaded();
		const read = (data: DataTransfer) => ({ dropped: droppedMentions(data), address: addressIn(data) });
		const place = await dragged(page, row(p3), read);
		assert.deepEqual(place.dropped, {
			from: p3,
			mentions: [mentionPart(WorkspaceMention, { workspace: p3 }, "p3")],
		});
		const { href } = link as HTMLAnchorElement;
		assert.deepEqual(place.address, [href, href]);
		const session = await dragged(page, row(loose), read);
		assert.deepEqual(session.dropped?.mentions, [mentionPart(SessionMention, { session: loose }, "Loose ends")]);
	});

	it("drags a row with its address at the Pi's public base", async () => {
		const { page, p3 } = await atPi();
		const link = (await present(row(p3))) as HTMLAnchorElement;
		await relayed(page);
		await page.loaded();
		const { pathname, search } = new URL(link.href);
		const address = `${RELAY_BASE}${pathname}${search}`;
		assert.deepEqual(await dragged(page, row(p3), addressIn), [address, address]);
	});

	it("drags a row with the page's own address while the public base isn't known", async () => {
		const { page, p3 } = await codingPage({}, ({ pi }) => ({
			address: at([pi]),
			refused: [[PublicBase, "test: not known"]],
		}));
		const link = (await present(row(p3))) as HTMLAnchorElement;
		await relayed(page);
		await page.loaded();
		assert.ok(link.href.startsWith(`${location.origin}/`), link.href);
		assert.deepEqual(await dragged(page, row(p3), addressIn), [link.href, link.href], "the drag not held back");
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	const frame = viewport.phone ? "[data-coding-drawer]" : "[data-coding-sidebar]";
	const rail = `${frame} [data-coding-rail]`;
	const foot = `${frame} [data-coding-rail-foot]`;

	/** The coding app at Loose ends, the rail open. */
	const atLoose = async () => {
		const opened = await codingPage({ viewport }, ({ pi, loose }) => ({ address: at([pi, loose]) }));
		await present(`[data-coding-session='${opened.loose}']`);
		await openRail(opened.page, viewport);
		return opened;
	};
	/** The coding app at Pi, the rail open. */
	const railAtPi = async () => {
		const opened = await codingPage({ viewport }, ({ pi }) => ({ address: at([pi]) }));
		await openRail(opened.page, viewport);
		return opened;
	};

	describe(`the rail (${form})`, () => {
		it(`starts a session from a project's ⋯ New…: its start screen there, Back to where the person was (${form})`, async () => {
			const { page, pi, p3, loose } = await atLoose();
			const start = here();
			await present(row(p3));
			// No "+" on a row: New… is the row menu's.
			await page.loaded();
			assert.ok(absent("[data-coding-row-new]"), "no row +");
			await page.user.click(await present(more(p3)));
			await page.user.click(await present(action("new")));
			// The add sheet at the project, Session first; a pick of it opens the start screen there (no make step).
			await page.user.click(await present('[data-things-recommended] [data-things-make="pi.sessions.session"]'));
			await present("[data-coding-start-composer]");
			await gone("[data-things-add-thing]");
			await waitFor(() => assert.equal(document.querySelector("[data-coding-where]")?.textContent, "p3"));
			// The sheet's entry replaced by the start screen.
			assert.deepEqual(page.moves.at(-1), { kind: "replace", to: pieceAt([pi, loose], `/-/~new/${p3}`) });
			await back();
			assert.equal(here(), start);
			await gone("[data-coding-start-composer]");
			assert.ok(absent("[data-things-add-thing]"), "no sheet");
		});

		// Mario, 2026-12-08: the rail was four rows of chrome, headings, Active repeating the session, a tree-hide button.
		it(`draws Search below New and Inbox in the foot, no headings, each session once; the foot's switch shows things (${form})`, async () => {
			const { page, pi, p3, loose } = await atLoose();
			await present(`${rail} ${row(p3)}`);
			const actions = `${rail} [data-coding-rail-actions]`;
			const create = await present(`${actions} [data-coding-new]`);
			const kinds = await present(`${actions} [data-coding-new] + [data-coding-new-more]`);
			const search = await present(`${actions} [data-command-menu-button]`);
			const inbox = await present(`${foot} [data-coding-inbox-entry]`);
			await page.loaded();
			assert.equal(search.textContent, "Search");
			assert.match(inbox.getAttribute("aria-label") ?? "", /^Inbox/);
			assert.ok(inbox.nextElementSibling?.matches("[data-coding-things-switch]"), "Inbox left of the things switch");
			create.focus();
			for (const next of [kinds, search]) {
				await page.user.keyboard("{Tab}");
				assert.ok(document.activeElement === next, "Tab follows the displayed order");
			}
			const sections = document.querySelectorAll<HTMLElement>(
				`${rail} [data-coding-browse] > [data-coding-section]`,
			);
			assert.deepEqual(
				Array.from(sections, (section) => section.dataset.codingSection),
				["pi.coding.pinned-section", "pi.coding.places", "pi.coding.archive-section"],
			);
			assert.equal(document.querySelectorAll("[data-coding-inbox-entry]").length, 1);
			await present(`${rail} [data-coding-section='pi.coding.archive-section'] [data-coding-archive-fold]`);
			assert.ok(absent(`${rail} [data-coding-search]`));
			assert.ok(absent(`${rail} [data-coding-pinned-label]`), "no label without pins");
			assert.ok(absent(`${rail} h3`), "no headings");
			// The session once (no Active repeating it), before the place.
			assert.equal(document.querySelectorAll(`${rail} ${row(loose)}`).length, 1);
			assert.deepEqual(itemsAt(pi), [loose, p3]);
			// All things (the rail foot's switch): Pi's own things after its sessions and places.
			const own = new Set<string | undefined>((await page.things.placesIn(pi)).map(({ thing }) => thing));
			await page.user.click(await present(`${foot} [data-coding-things-switch='content']`));
			await present(`${foot} [data-coding-things-switch='all']`);
			await present(`${rail} [data-coding-level='${pi}'] [data-coding-thing]`);
			await page.loaded();
			const [first, second, ...things] = itemsAt(pi);
			assert.deepEqual([first, second], [loose, p3]);
			assert.ok(things.length > 5 && things.every((thing) => own.has(thing)), `Pi's own things: ${things}`);
			assert.ok(absent(`${rail} [data-things-from]`), "no from");
		});

		it(`opens the start screen at the root from + New; Back returns (${form})`, async () => {
			const { page, pi, loose } = await atLoose();
			const start = here();
			await page.user.click(await present(`[data-coding-rail='${pi}'] > div [data-coding-new]`));
			await present("[data-coding-start-composer]");
			await page.loaded();
			assert.ok(absent("[data-things-add-thing]"), "no add sheet");
			assert.equal(here(), pieceAt([pi, loose], `/-/~new/${pi}`));
			await back();
			assert.equal(here(), start);
		});

		it(`lists the recommended kinds and New Thing… in + New's ⋯; New Thing… opens the add sheet, Back closes it (${form})`, async () => {
			const { page, pi } = await railAtPi();
			const start = here();
			await page.user.click(await present(`[data-coding-rail='${pi}'] > div [data-coding-new-more]`));
			const entry = "[data-coding-new-menu] [data-coding-new-entry]";
			await present(`${entry}[data-coding-new-entry='any']`);
			await page.loaded();
			const listed = [...document.querySelectorAll<HTMLElement>(entry)];
			// Recommended at Pi in the coding app, as the reader may make them, then New Thing… last.
			assert.deepEqual(
				listed.map((e) => e.dataset.codingNewEntry),
				["pi.sessions.session", "pi.coding.project", "any"],
			);
			// A session and a project by their own words, which a language can make agree with the noun.
			assert.deepEqual(
				listed.map((e) => e.textContent?.trim()),
				["New session", "New project…", "New thing…"],
			);
			await page.user.click(await present(`${entry}[data-coding-new-entry='any']`));
			await present(`[data-things-add-thing='${pi}'] [data-things-recommended]`);
			await back();
			await gone("[data-things-add-thing]");
			assert.equal(here(), start);
		});

		it(`starts a session from + New's ⋯ New Session (${form})`, async () => {
			const { page, pi } = await railAtPi();
			await page.user.click(await present(`[data-coding-rail='${pi}'] > div [data-coding-new-more]`));
			await page.user.click(await present("[data-coding-new-menu] [data-coding-new-entry='pi.sessions.session']"));
			await present("[data-coding-start-composer]");
			await gone("[data-coding-new-menu]");
			assert.equal(here(), pieceAt([pi], `/-/~new/${pi}`));
		});
	});
}

/** The test app's app a place opens with, and the page facet that brings it. */
const BOARD = ids.view("roam-test-app.global");
const TEST_APP = [{ name: "test-app", facet: testApp }];
const onBoard = { kind: "app", app: BOARD } as const;

describe("a place opening with another app in the rail", () => {
	it("draws its icon, its row leaves the coding app in one step, a session below it stays; Back returns", async () => {
		const { page, pi, p3, deployFix } = await codingPage({ facets: TEST_APP }, async ({ pi, p3, things }) => {
			await things.setOpensWith({ workspace: p3, opensWith: onBoard });
			return { address: at([pi]) };
		});
		const start = here();
		const icon = await present(`[data-coding-item='${p3}'] [data-coding-opens-in]`);
		assert.equal(icon.getAttribute("aria-label"), "Opens in Global");
		let before = page.moves.length;
		await page.user.click(await present(row(p3)));
		const board = `/w/${pi}/${p3}?app=${BOARD}`;
		await waitFor(() => assert.equal(here(), board));
		await present(`[data-app="${BOARD}"]`);
		assert.deepEqual(page.moves.slice(before), [
			{ kind: "push", to: `/at/w/${p3}?from=pi.coding.app` },
			{ kind: "replace", to: board },
		]);
		await back();
		assert.equal(here(), start);
		// A session below it stays in the coding app (only the place's own Opens with leaves), without the icon, and its
		// ⋯ offers no "Open in": the place's app is reached through the place.
		await page.user.click(await present(`[data-coding-fold='${p3}']`));
		const link = await present(row(deployFix));
		await page.loaded();
		assert.ok(link.querySelector("[data-coding-opens-in]") === null, "no icon on the session");
		before = page.moves.length;
		await page.user.click(link);
		await waitFor(() => assert.equal(here(), at([pi, p3, deployFix])));
		await present(`[data-coding-session='${deployFix}']`);
		assert.deepEqual(
			page.moves.slice(before).map(({ kind }) => kind),
			["push", "replace"],
			"one step",
		);
		await back();
		assert.equal(here(), start);
		await page.user.click(await present(more(deployFix)));
		await present(action("rename"));
		await page.loaded();
		assert.ok(absent(action("open-in")), "no Open in");
	});
});

describe("a level's sessions", () => {
	/**
	 * Six sessions in Pi, newest first, all of them newer than Loose ends. The second as it was made: a case opens it, and
	 * its worker then says when it was last active, which is that; another time would move the rows under a press.
	 */
	const six = async ({ session, things, loose }: CodingTree): Promise<readonly SessionId[]> => {
		const newer: SessionId[] = [];
		const now = Date.now();
		const touched = (row: SessionId, minutesAgo: number) =>
			things.setFacts({
				row,
				kind: SessionWorkspace.name,
				touchedAt: ids.epochMs(now - minutesAgo * 60_000),
			});
		for (let n = 1; n <= 6; n++) {
			const made = await session(`S${n}`);
			if (n !== 2) await touched(made, n - 2);
			newer.push(made);
		}
		await touched(loose, 7);
		return newer;
	};

	it("show every one, newest first, then the level's places: none folded away", async () => {
		const { page, pi, p3, loose, newer } = await codingPage({}, async (tree) => {
			const newer = await six(tree);
			return { address: at([tree.pi]), newer };
		});
		await present(`[data-coding-item='${loose}']`);
		await page.loaded();
		assert.deepEqual(itemsAt(pi), [...newer, loose, p3]);
	});

	// Mario, 2026-12-18: on a phone the neighbour opened under the drawer, then its close went back to the archived one.
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`archiving the shown one opens its place's start composer in its place; another's archive moves nothing (${form})`, async () => {
			const { page, pi, newer } = await codingPage({ viewport }, async (tree) => {
				const newer = await six(tree);
				return { address: at([tree.pi, newer[1]!]), newer };
			});
			const menu = viewport.phone ? "[data-coding-menu-sheet]" : "[data-coding-menu]";
			const archive = async (session: SessionId) => {
				await page.user.click(await present(more(session)));
				await page.user.click(await present(`${menu} ${action("archive")}`));
				await gone(menu);
			};
			await present(`[data-coding-session='${newer[1]}']`);
			await openRail(page, viewport);
			await present(row(newer[5]!));
			await page.loaded();
			const before = page.moves.length;
			await archive(newer[4]!);
			await gone(row(newer[4]!));
			await waitFor(() =>
				assert.equal(
					document.activeElement?.getAttribute("data-coding-row"),
					newer[5],
					"Archive focuses the neighbour",
				),
			);
			if (!viewport.phone) assert.equal(page.moves.length, before, "not the shown one: no move");
			await archive(newer[1]!);
			await waitFor(() => assert.equal(here(), at([pi])));
			await present("[data-coding-start-composer]");
			await gone("[data-coding-session]");
			if (viewport.phone) await gone("[data-coding-drawer]");
			const behind = entries().slice(0, navigation.currentEntry!.index + 1);
			assert.ok(!behind.includes(at([pi, newer[1]!])), "Back never returns to it");
			const others = newer.filter((session) => session !== newer[1]);
			assert.ok(
				page.moves.slice(before).every(({ to }) => others.every((session) => !to.includes(session))),
				"never a neighbour",
			);
		});
	}
});

// A place opening with another app links by its id at once (the page resolves the app on arrival); its mark waits for
// its own facts.
describe("a rail link before the place's own facts are in", () => {
	it("links the place by id at once, draws its app's mark once its facts are in, and its tap opens that app", async () => {
		const { page, pi, p3, blog } = await codingPage({ facets: TEST_APP }, async ({ pi, p3, place, things }) => {
			const blog = await place("Blog", p3, Place);
			await things.setOpensWith({ workspace: blog, opensWith: onBoard });
			return { address: at([pi]), blog };
		});
		// Folded at Pi: open p3 with Blog's own hold held back.
		const fold = await present(`[data-coding-fold='${p3}'][aria-expanded='false']`);
		await page.loaded();
		page.frames.gate(blog);
		await page.user.click(fold);
		await waitFor(() => assert.ok(page.frames.held().length > 0, "Blog's hold held back"));
		const link = await present(row(blog));
		assert.equal(link.getAttribute("href"), `/at/w/${blog}?from=pi.coding.app`, "a link by id at once");
		assert.ok(link.querySelector("[data-coding-opens-in]") === null, "no mark before its facts");
		page.frames.release();
		await present(`${row(blog)} [data-coding-opens-in]`);
		await page.user.click(await present(row(blog)));
		await waitFor(() => assert.equal(here(), `/w/${pi}/${p3}/${blog}?app=${BOARD}`));
	});
});

// Astra, 4b round 1: apps.md's redesign recipe lost to the built-in rail without `replaces`.
describe("a redesigned rail", () => {
	it("focuses Pinned and Places, not a plugin's copy of the session", async () => {
		const { page, loose } = await codingPage({ facets: [...REDESIGNED, ...PINS] }, ({ pi }) => ({
			address: at([pi]),
		}));
		const session = row(loose);
		const tree = "[data-test-my-rail] [data-coding-places]";
		const pinned = "[data-test-my-rail] [data-coding-pinned]";
		await present(`[data-test-root-sessions] ${session}`);
		await page.user.click(await present(`${tree} ${more(loose)}`));
		await page.user.click(await present(`[data-coding-menu] ${action("pin")}`));
		await present(`${pinned} ${session}`);
		await waitFor(() =>
			assert.ok(document.activeElement?.matches(`${pinned} ${session}`), "Pin focuses Pinned in a replacement"),
		);
		await page.user.click(await present(`${pinned} [data-coding-more]`));
		await page.user.click(await present(`[data-coding-menu] ${action("unpin")}`));
		await present(`${tree} ${session}`);
		await waitFor(() =>
			assert.ok(document.activeElement?.matches(`${tree} ${session}`), "Unpin skips the plugin's copy"),
		);
	});

	it("replaces RailView through Components with replaces, the sections drawn over the model", async () => {
		const { page, pi } = await codingPage({ facets: REDESIGNED }, ({ pi }) => ({ address: at([pi]) }));
		const rail = `[data-test-my-rail='${pi}']`;
		await present(`${rail} [data-coding-places]`);
		await present(`${rail} > [data-test-my-section="pi.coding.archive-section"] [data-coding-archive]`);
		await present(`${rail} > [data-test-my-section="pi.coding.search"]`);
		await present(`${rail} > [data-test-my-section="pi.coding.places"]`);
		await page.loaded();
		assert.ok(absent("[data-coding-rail]"), "the built-in rail replaced");
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`a plugin's section in the rail (${form})`, () => {
		it("places a contributed action by order in the header and keeps it mounted while searching", async () => {
			const { page, pi } = await codingPage({ viewport, facets: PINS }, ({ pi }) => ({ address: at([pi]) }));
			await openRail(page, viewport);
			const header = "[data-coding-rail-actions]";
			const search = await present(`${header} [data-command-menu-button]`);
			const extra = `[data-test-root-action='${pi}']`;
			const added = await present(`${header} [data-command-menu-button] + ${extra}`);
			await page.loaded();
			assert.equal(document.querySelectorAll(extra).length, 1, "no second copy among the groups");
			await page.user.click(added);
			await present("[data-coding-things-switch='all']");
			await page.user.click(search);
			await present("[data-command-menu] input");
			assert.ok(document.querySelector(extra) === added, "search keeps header actions mounted");
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			if (viewport.phone) await openRail(page, viewport);
			assert.ok(document.querySelector(extra) === added && !added.closest("[hidden]"));
		});

		it(`draws its rows: they open and have menus; a menu's Settings opens Settings, Back returns (${form})`, async () => {
			const { page, loose } = await codingPage({ viewport, facets: PINS }, ({ pi, p3 }) => ({
				address: at([pi, p3]),
			}));
			const rail = viewport.phone ? "[data-coding-drawer]" : "[data-coding-sidebar]";
			const own = `${rail} [data-test-root-sessions]`;
			// The rail stays mounted (the phone's drawer keeps it while closed): the section holds with the drawer never
			// opened.
			await waitFor(() =>
				assert.ok((window as { rootSessionsHeld?: number }).rootSessionsHeld !== undefined, "held"),
			);
			await openRail(page, viewport);
			await page.user.click(await present(`${own} ${row(loose)}`));
			await present(`[data-coding-session='${loose}']`);
			// The plugin's row has the row menu.
			await openRail(page, viewport);
			await page.user.click(await present(`${own} [data-coding-more]`));
			await present(action("rename"));
			// Closed again: Escape on a desktop's menu; on a phone Back closes its sheet and the drawer (one entry for the
			// stack of sheets).
			if (viewport.phone) await back();
			else await page.user.keyboard("{Escape}");
			await gone("[data-coding-action]");
			if (viewport.phone) await gone("[data-coding-drawer] [data-coding-rail]");
			// Its row menu's Settings opens the tab; Back returns.
			const session = here();
			await openRail(page, viewport);
			await page.user.click(await present(`${own} [data-coding-more]`));
			await page.user.click(await present(action("settings")));
			await present('[data-coding-session-settings="things"]');
			await back();
			await waitFor(() => assert.equal(here(), session, "Back returns to the session"));
			await present('[data-coding-area="transcript"]');
		});
	});

	// Opus and Astra, 4b round 1: a row the tree doesn't hold (a plugin's section's thing or session, its place folded)
	// kept a loading menu; a folded session's Rename was refused once its menu had closed for the dialog.
	describe(`the rail's menus on rows the tree doesn't hold (${form})`, () => {
		/** The plugin's section over Plan, a document in p3, folded; the rail open. */
		const deep = async () => {
			const opened = await codingPage({ viewport, facets: DEEP_PINS }, async ({ pi, p3, thing }) => {
				await thing(DocumentKind, "Plan", p3);
				return { address: at([pi]) };
			});
			await openRail(opened.page, viewport);
			return opened;
		};

		it(`a plugin's thing row and a session below a folded place have their menus (${form})`, async () => {
			const { page, p3 } = await deep();
			await present(`[data-coding-fold='${p3}'][aria-expanded='false']`);
			await page.user.click(
				await present("[data-test-deep-things='place'] [data-test-pin-from='here'] [data-coding-more]"),
			);
			await present(action("rename"));
			await page.user.keyboard("{Escape}");
			await gone("[data-coding-action]");
			await page.user.click(await present("[data-test-deep-sessions] [data-coding-more]"));
			await present(action("rename"));
		});

		it(`renames a folded session from its menu: the dialog keeps what its call needs (${form})`, async () => {
			const { page, loose } = await codingPage({ viewport }, ({ pi }) => ({ address: at([pi]) }));
			await openRail(page, viewport);
			await page.user.click(await present(more(loose)));
			await present(action("rename"));
			// The menu's items come with what it holds: one above moves Rename.
			await page.loaded();
			await page.user.click(await present(action("rename")));
			// The name a field in place (the row on a desktop, the sheet's head on a phone): Enter saves.
			const field = await present(viewport.phone ? "[data-things-row-rename]" : "[data-coding-rename]");
			await page.user.clear(field);
			await page.user.type(field, "Renamed loose");
			await page.user.keyboard("{Enter}");
			await waitFor(() => assert.equal(document.querySelector(row(loose))?.textContent, "Renamed loose"));
			assert.deepEqual(
				page.calls.log
					.filter(({ contract }) => contract !== RequestInbox.name)
					.map(({ contract, params, method, args }) => ({ contract, params, method, args })),
				[
					{
						contract: "pi.things.workspace",
						params: { workspace: loose },
						method: "setName",
						args: [{ name: "Renamed loose" }],
					},
				],
				"one rename, of the session",
			);
		});

		// Astra, 4b round 1 recheck: a folded session's thing waited for a hold of the session the tree never makes.
		it(`links a plugin's thing in a folded session as the rail knows it (${form})`, async () => {
			const { page, loose } = await deep();
			const agent = (await page.things.placesIn(loose)).find(({ kind }) => kind === AgentKind.name)!.thing;
			// Its target by id from the coding app: the page resolves it on arrival.
			const link = `[data-test-deep-things='session'] [data-test-pin-from='here'] [data-coding-thing='${agent}']`;
			await waitFor(() =>
				assert.equal(
					document.querySelector(link)?.getAttribute("href"),
					`/at/w/${loose}/t/${agent}?from=pi.coding.app`,
				),
			);
		});
	});
}

/** A coding tools row of the plugin's section, in p3 or from above it. */
const toolsRow = (from: "here" | "above") =>
	`[data-test-deep-things='place'] [data-test-pin-kind='${CodingToolsKind.name}'][data-test-pin-from='${from}']`;

// Things-decisions 235: Hide on a shown override thing from above hides its kind from above here.
describe("the rail's menu on an override thing from above", () => {
	it("offers Hide on a shown override thing from above, things off", async () => {
		const { page } = await codingPage({ facets: DEEP_PINS }, ({ pi }) => ({ address: at([pi]) }));
		await page.user.click(await present(`${toolsRow("above")} [data-coding-more]`));
		await present(`[data-coding-menu] ${action("hide")}`);
	});
});

describe("the rail's dialogs when their item goes", () => {
	it("closes a thing's Remove confirmation once a demotion takes its Remove", async () => {
		const { page, p3, role } = await codingPage({ as: "outsider", facets: DEEP_PINS }, async (tree) => {
			const { pi, p3, role, thing } = tree;
			await role(pi, "viewer");
			await role(p3, "editor");
			await thing(CodingToolsKind, "Plan", p3, { disabled: [] });
			return { address: at([pi]), role };
		});
		await page.user.click(await present(`${toolsRow("here")} [data-coding-more]`));
		await page.user.click(await present(`[data-coding-menu] ${action("remove")}`));
		await present("[data-coding-confirm]");
		await role(p3, "viewer");
		await gone("[data-coding-confirm]");
	});
});
