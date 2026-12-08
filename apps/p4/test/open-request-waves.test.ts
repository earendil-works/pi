// How many request waves each open sends one after another (ERNDL-1476), in a browser over a link delayed 80 ms each
// way, on a quiet fixture: a wave is the requests (`hold`, `follow`, `call`) the page sends before it reads an answer
// to them; a request it sends after reading an answer (`bound`, `state`, `result`, `failed`, `error`, `loading`,
// `gone`) starts the next. It counts what the page waits for its requests' answers, not network round trips: the
// flow-control window's stalls (an `ack`, then the provider's next answer) are not counted, and a page busy rendering
// can split a wave (the reason for the long delay). First-answer guarantees (a hold's follow set in its first live
// state) are pinned by Chord's tests, not here. What it pins: a hold names the followed members its holder reads, so
// its first answer carries them; a held reference keeps following what its holders named until it is released (Back
// sends nothing); a workspace's address holds its `Workspace` beside `Locate`; a thing's row opens the thing at the
// address naming its view, whose hold leaves with `Locate`. The numbers, desktop and phone, as Anna (in Team and Team 2
// with the management ticks): a workspace's link 2 (its `Locate` and `Workspace`, then its view's lists; on a phone,
// then its parent's `Workspace` for General), a crumb to a workspace not held 2, a notebook from What is here 1, a
// reload of its address 1, a typed link to a notebook naming no view 2 (`Locate`, then the view's hold with its list),
// a thing's Share 1, a section a phone expands 1, Back within the linger 0 (also to a notebook after its Settings
// face), "+ New"'s menu 1 (the place's things list, read only once it opens and only with an override kind in `makes`)
// and its sheet then 0; Pi opens with nothing there, so its places draw their own views. Every built-in plugin is in,
// the coding plugin too: the app switcher reads only page-wide holds (the `Apps` registry, Pi, `DefaultApp`), so it
// adds no wave to a reload or a typed link (ERNDL-1510). The coding app's settings
// sheet from the gear (Pi opening with the coding app, as on a fresh Pi): the level's `ManagedThingsList` and
// `ThingKindsView` in one wave (its `Workspace` the rail's; on a desktop the place's view behind the modal holds them
// already), then what its first section's part (desktop) or the list's summaries (phone) read: 3. A workspace opens
// here by its link and by a crumb. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { starterOpensWith } from "../plugins/coding/test/starter-coding.ts";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";

/**
 * The link's delay each way: long enough that the waves of one open never blur into each other, also on a loaded
 * machine (at 40 ms, a page busy rendering sent a hold of the first wave after an answer had come in).
 */
const DELAY = 80;

/** Who writes the fixture's rows. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/**
 * What the page runs before its own scripts: every link frame (but pings) logged with its kind and a time, each
 * delayed `DELAY` ms each way; `window.__last` is the time of the last frame or DOM change, so a test can wait until
 * the page is quiet.
 */
const INSTRUMENT = `(() => {
const D = ${DELAY};
const KINDS = ["hello", "hold", "release", "call", "abort", "bound", "state", "failed", "result", "error", "gone",
	"retry", "loading", "ack", "closed", "ping", "pong", "revoke", "event", "follow"];
const log = window.__frames = [];
window.__last = 0;
const act = () => { window.__last = performance.now(); };
const bytesOf = (data) => typeof data === "string" ? new TextEncoder().encode(data)
	: ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
const kindOf = (data) => KINDS[bytesOf(data)[0] & 0x1f] ?? "?";
const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (data) {
	const kind = kindOf(data);
	if (kind !== "ping" && kind !== "pong") {
		// A hold's frame names its contract in plain text: kept, so a test can say which holds made a wave.
		log.push({ dir: "out", kind, text: kind === "hold" ? new TextDecoder().decode(bytesOf(data)) : "" });
		act();
	}
	const socket = this;
	setTimeout(() => { if (socket.readyState === 1) send.call(socket, data); }, D);
};
const add = WebSocket.prototype.addEventListener;
WebSocket.prototype.addEventListener = function (type, listener, options) {
	if (type !== "message") return add.call(this, type, listener, options);
	const socket = this;
	return add.call(this, type, (event) => setTimeout(() => {
		const kind = event.data instanceof ArrayBuffer ? kindOf(event.data) : "?";
		if (kind !== "ping" && kind !== "pong") log.push({ dir: "in", kind });
		listener.call(socket, event);
		if (kind !== "ping" && kind !== "pong") act();
	}, D), options);
};
const ALL_CHANGES = { subtree: true, childList: true, attributes: true, characterData: true };
const watch = () => new MutationObserver(act).observe(document, ALL_CHANGES);
if (document.documentElement) watch(); else document.addEventListener("readystatechange", watch, { once: true });
})();`;

/** The fixture's ids. */
type Tree = {
	readonly pi: string;
	readonly team: string;
	readonly project: string;
	readonly team2: string;
	readonly notes: readonly string[];
};

/**
 * A page as Anna at `viewport` over the link above: Team and Team 2 below Pi (Team with a child Project), five
 * notebooks and ten persons in each, Anna in both with the management ticks; Pi opening with the coding app, as the
 * coding plugin's starter pass sets it on a fresh Pi.
 */
async function annasPage(viewport: Viewport): Promise<{ page: OpenedPage; tree: Tree }> {
	let tree: Tree = { pi: "", team: "", project: "", team2: "", notes: [] };
	const page = await openPage(
		{
			plugins: [],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (r) => {
					const store = await r.get(ThingsStore, {});
					const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, r)).items[0]!.workspace;
					const make = (workspace: string, name: string) =>
						store.makeWorkspace(
							{
								kind: ids.kind("p4.things.plain"),
								workspace: ids.workspace(workspace),
								name,
								input: {},
								by: BY,
							},
							r,
						);
					const team = await make(pi, "Team");
					const team2 = await make(pi, "Team 2");
					const project = await make(team, "Project");
					const notes: string[] = [];
					for (let i = 0; i < 5; i++) {
						notes.push(
							await store.make(
								{
									kind: ids.kind("p4.notes.notes"),
									workspace: team,
									name: `Notebook ${i}`,
									input: {},
									by: BY,
								},
								r,
							),
						);
						await store.make(
							{
								kind: ids.kind("p4.notes.notes"),
								workspace: team2,
								name: `Other ${i}`,
								input: {},
								by: BY,
							},
							r,
						);
					}
					for (let i = 0; i < 10; i++) {
						const person = await store.createPerson({ name: `Person ${i}`, madeBy: BY }, r);
						for (const w of [team, team2]) {
							await store.setRole(
								{ workspace: w, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
								r,
							);
						}
					}
					const anna = await store.createPerson({ name: "Anna", madeBy: BY }, r);
					const party = { kind: "person", person: anna } as const;
					for (const w of [team, team2]) {
						// An Admin: every workspace tick (Move, Hide, Rename, Share).
						await store.setRole({ workspace: w, party, role: "admin", source: BY, by: BY }, r);
					}
					await starterOpensWith(store, pi, r);
					tree = { pi, team, project, team2, notes };
					return { kind: "person", person: anna, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: INSTRUMENT });
	return { page, tree };
}

/**
 * Pi opening with nothing, as its owner may set it in Pi's Settings: its places draw their own views by the view order
 * (the generic pages these pins measure), not the coding app.
 */
async function viewOrderAtPi(page: OpenedPage, tree: Tree): Promise<void> {
	await page.server.host.root(
		async (ctx) =>
			(await ctx.get(ThingsStore, {})).setOpensWith({ workspace: ids.workspace(tree.pi), opensWith: null }, ctx),
		context,
	);
}

/** The page is quiet: no frame and no DOM change for a while longer than a round trip. */
const QUIET = `performance.now() - window.__last > ${400 + 2 * DELAY}`;

/**
 * Runs `action` in the page once it is quiet, waits until `shown` holds and the page is quiet again, and answers how
 * many waves the open took (see the file's head).
 */
async function waves(page: OpenedPage, action: string, shown: string): Promise<number> {
	const b = page.browser;
	await b.wait(QUIET);
	const mark = await b.evaluate<number>(`(() => { const at = window.__frames.length; ${action}; return at; })()`);
	await b.wait(shown);
	await b.wait(QUIET);
	return counted(await b.evaluate<{ dir: string; kind: string }[]>(`window.__frames.slice(${mark})`));
}

/**
 * The page reloaded at its address (`path` none), or loaded at `path`: how many waves its first document took until
 * `shown` held (its hello apart).
 */
async function loaded(page: OpenedPage, shown: string, path?: string): Promise<number> {
	const b = page.browser;
	await b.wait(QUIET);
	if (path === undefined) await b.reload();
	else await page.open(path);
	await b.wait(shown);
	await b.wait(QUIET);
	return counted(await b.evaluate<{ dir: string; kind: string }[]>("window.__frames"));
}

/** What answers a request: what a request sent after it waited for (an `ack` or an event answers none). */
const ANSWERS: ReadonlySet<string> = new Set(["bound", "state", "result", "failed", "error", "loading", "gone"]);

/** The request waves of `frames` (see the file's head). */
function counted(frames: readonly { readonly dir: string; readonly kind: string }[]): number {
	let count = 0;
	let arrived = false;
	for (const frame of frames) {
		if (frame.dir === "in") arrived ||= ANSWERS.has(frame.kind);
		else if (frame.kind === "hold" || frame.kind === "follow" || frame.kind === "call") {
			if (count === 0 || arrived) count += 1;
			arrived = false;
		}
	}
	return count;
}

/** The contracts `frames` held, wave by wave (see `counted`), as `p4.<plugin>.<name>` names. */
function heldPerWave(
	frames: readonly { readonly dir: string; readonly kind: string; readonly text?: string }[],
): string[][] {
	const result: string[][] = [];
	let arrived = false;
	for (const frame of frames) {
		if (frame.dir === "in") arrived ||= ANSWERS.has(frame.kind);
		else if (frame.kind === "hold" || frame.kind === "follow" || frame.kind === "call") {
			if (result.length === 0 || arrived) result.push([]);
			arrived = false;
			const contract = frame.kind === "hold" ? /p4\.[a-z-]+\.[a-z.-]+/.exec(frame.text ?? "")?.[0] : undefined;
			result.at(-1)!.push(contract ?? frame.kind);
		}
	}
	return result;
}

const click = (selector: string) => `document.querySelector(${JSON.stringify(selector)}).click()`;
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** The address of the workspace at `ids` (from Pi down), with `rest` after it. */
const pathTo = (ids: readonly string[], rest = "") => `/w/${ids.join("/")}${rest}`;

describe("request waves per open", { skip: BROWSER_SKIP }, () => {
	it("desktop: a workspace 2, a notebook 1 (its reload too), a thing's Share 1, Back 0", async () => {
		const { page, tree } = await annasPage(DESKTOP);
		try {
			await viewOrderAtPi(page, tree);
			const workspace = (w: string) =>
				[
					`location.pathname.endsWith("${w}/settings")`,
					present("[data-things-what-is-here][data-things-held]"),
					present(`[data-things-share="${w}"][data-things-share-ready] [data-things-share-row]`),
				].join(" && ");
			const notebook = `document.body.textContent.includes("No notes yet")`;
			const share = [
				present('[data-things-settings="thing"]'),
				present("[data-things-share-ready] [data-things-share-row]"),
			].join(" && ");
			const team = pathTo([tree.pi, tree.team]);
			await page.open("/");
			await page.browser.wait(present("[data-frame]"));
			const seen: Record<string, number> = {};
			// A workspace's link: its `Locate` and its `Workspace` together, then its view's lists.
			seen.link = await loaded(page, workspace(tree.team), team);
			seen.notebook = await waves(page, click(`[data-things-open="${tree.notes[0]}"]`), notebook);
			seen.menu = await waves(page, click("[data-view-menu]"), present('[data-view-choice="settings"]'));
			seen.share = await waves(page, click('[data-view-choice="settings"]'), share);
			seen.backToNotebook = await waves(page, "history.back()", notebook);
			seen.backToTeam = await waves(page, "history.back()", workspace(tree.team));
			seen.another = await waves(page, click(`[data-things-open="${tree.notes[1]}"]`), notebook);
			// The notebook's address names its view: a reload holds it with the page's first holds.
			seen.reload = await loaded(page, notebook);
			// An address naming no view (a typed link): `Locate` decides the view, whose hold names its list: 2.
			seen.typed = await loaded(page, notebook, pathTo([tree.pi, tree.team], `/t/${tree.notes[2]}`));
			// A crumb to a workspace not held: as its link.
			await page.open(pathTo([tree.pi, tree.team, tree.project]));
			await page.browser.wait(workspace(tree.project));
			seen.crumb = await waves(page, click(`[data-crumb="${tree.team}"]`), workspace(tree.team));
			seen.backToProject = await waves(page, "history.back()", workspace(tree.project));
			// "+ New" opened: its menu holds the place's things list (an override kind, Defaults, is in `makes`: what
			// "Override here" reads), the place itself held already; More… then holds nothing more.
			seen.newMenu = await waves(
				page,
				click("[data-things-what-is-here] [data-things-new]"),
				present("[data-things-new-menu] [data-things-new-pick]"),
			);
			seen.newSheet = await waves(page, click("[data-things-new-more]"), present("[data-things-recommended]"));
			assert.deepEqual(seen, {
				link: 2,
				notebook: 1,
				menu: 0,
				share: 1,
				// The notebook's Settings face took it naming nothing; its entry still follows its list (the union of what
				// its holders named).
				backToNotebook: 0,
				backToTeam: 0,
				another: 1,
				reload: 1,
				typed: 2,
				crumb: 2,
				backToProject: 0,
				newMenu: 1,
				newSheet: 0,
			});
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("phone: a workspace 2, a section 1, a notebook 1, Back 0", async () => {
		const { page, tree } = await annasPage(PHONE);
		try {
			await viewOrderAtPi(page, tree);
			const fields = `'[data-things-settings="workspace"] [data-things-section-fields="general"]'`;
			// The name: in Rename's field (Anna, an Admin, renames the workspace itself), else as text.
			const general = (w: string, name: string) =>
				`location.pathname.endsWith("${w}/settings") && ` +
				`(document.querySelector(${fields})?.textContent.includes(${JSON.stringify(name)}) || ` +
				`document.querySelector(${fields})?.querySelector("[data-things-rename-input]")?.value === ${JSON.stringify(name)})`;
			const notebook = `document.body.textContent.includes("No notes yet")`;
			const toggle = (section: string) => click(`[data-things-section-toggle="${section}"]`);
			await page.open("/");
			await page.browser.wait(present("[data-frame]"));
			const seen: Record<string, number> = {};
			seen.link = await loaded(page, general(tree.team, "Team"), pathTo([tree.pi, tree.team]));
			seen.what = await waves(
				page,
				toggle("what"),
				present("[data-things-what-is-here][data-things-held] [data-things-open]"),
			);
			seen.share = await waves(page, toggle("share"), present("[data-things-share-ready] [data-things-add-people]"));
			seen.notebook = await waves(page, click(`[data-things-open="${tree.notes[0]}"]`), notebook);
			seen.backToTeam = await waves(page, "history.back()", general(tree.team, "Team"));
			await page.open(pathTo([tree.pi, tree.team, tree.project]));
			await page.browser.wait(general(tree.project, "Project"));
			seen.places = await waves(
				page,
				click("[data-place]"),
				present(`[data-places-sheet] [data-crumb="${tree.team}"]`),
			);
			seen.crumb = await waves(
				page,
				click(`[data-places-sheet] [data-crumb="${tree.team}"]`),
				general(tree.team, "Team"),
			);
			assert.deepEqual(seen, {
				// The workspace's `Locate` and `Workspace`, then its parent's `Workspace` (General's Archive needs its
				// ticks, its id from the workspace's `info`).
				link: 2,
				what: 1,
				share: 1,
				notebook: 1,
				backToTeam: 0,
				places: 0,
				crumb: 2,
			});
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("request waves of the coding app's settings sheet", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`the gear's sheet holds the level's ManagedThingsList and ThingKindsView in one wave, then its parts: 3 (${form})`, async () => {
			// The coding plugin kept: its starter pass makes Pi open with the coding app, so Team draws in it.
			const { page, tree } = await annasPage(viewport);
			try {
				await page.open(pathTo([tree.pi, tree.team]));
				await page.browser.wait(present("[data-coding-settings-gear]"));
				const b = page.browser;
				await b.wait(QUIET);
				const mark = await b.evaluate<number>(
					`(() => { const at = window.__frames.length; ${click("[data-coding-settings-gear]")}; return at; })()`,
				);
				await b.wait(
					`${present(`[data-coding-settings="${tree.team}"][data-coding-settings-form="${form}"]`)} && ${present("[data-coding-settings-entry]")}`,
				);
				await b.wait(QUIET);
				const held = heldPerWave(await b.evaluate(`window.__frames.slice(${mark})`));
				const level = (wave: readonly string[]) =>
					wave.filter(
						(contract) => contract === "p4.things.managed-things-list" || contract === "p4.things.kinds",
					);
				if (form === "desktop") {
					// The place's view behind the modal holds its list and the kinds view already: the sheet adds none.
					assert.deepEqual(held.flatMap(level), []);
				} else {
					// The level's list and the kinds view together, in the first wave (its Workspace is the rail's).
					assert.deepEqual([...level(held[0] ?? [])].sort(), ["p4.things.kinds", "p4.things.managed-things-list"]);
				}
				// Then what the shown part or the list's summaries read: the Defaults' row, the thing, its models and
				// machines (desktop); a summary's lists, then the Defaults (phone).
				assert.equal(held.length, 3, JSON.stringify(held));
				assert.deepEqual(page.browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
