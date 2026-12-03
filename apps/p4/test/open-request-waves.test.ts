// How many request waves each open sends one after another (ERNDL-1476), in a browser over a link delayed 80 ms each
// way, on a quiet fixture: a wave is the requests (`hold`, `follow`, `call`) the page sends before it reads an answer
// to them; a request it sends after reading an answer (`bound`, `state`, `result`, `failed`, `error`, `loading`,
// `gone`) starts the next. It counts what the page waits for its requests' answers, not network round trips: the
// flow-control window's stalls (an `ack`, then the provider's next answer) are not counted, and a page busy rendering
// can split a wave (the reason for the long delay). First-answer guarantees (a hold's follow set in its first live
// state) are pinned by Chord's tests, not here. What it pins: a hold names the followed members its holder reads, so
// its first answer carries them; a held reference keeps following what its holders named until it is released (Back
// sends nothing); a thing's row opens the thing at the address naming its view, whose hold leaves with `Locate`. The
// numbers, desktop and phone, as Anna (in Team and Team 2 with the management ticks): a workspace from the switcher 2
// (its `Workspace`, then its view's lists; on a phone its `Workspace`, then its `Locate` and its parent's `Workspace`
// for General), a notebook from What is here 1, a reload of its address 1, a typed link to a notebook naming no view 2
// (`Locate`, then the view's hold with its list), a thing's Who may 1, a section a phone expands 1, Back within the
// linger 0 (also to a notebook after its Settings face, which names no list). Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../plugins/things/contract.server.ts";

/**
 * The link's delay each way: long enough that the waves of one open never blur into each other, also on a loaded
 * machine (at 40 ms, a page busy rendering sent a hold of the first wave after an answer had come in).
 */
const DELAY = 80;

/** Who writes the fixture's rows. */
const BY = { kind: "plugin", plugin: "test" } as const;

/** The ticks Anna gets in each team: she sees Who may and the management listing. */
const TICKS = ["link", "hide", "rename", "managePeople", "manageTicks"];

/**
 * What the page runs before its own scripts: every link frame (but pings) logged with its kind and a time, each delayed
 * `DELAY` ms each way; `window.__last` is the time of the last frame or DOM change, so a test can wait until the page is
 * quiet.
 */
const INSTRUMENT = `(() => {
const D = ${DELAY};
const KINDS = ["hello","hold","release","call","abort","bound","state","failed","result","error","gone","retry","loading","ack","closed","ping","pong","revoke","event","follow"];
const log = window.__frames = [];
window.__last = 0;
const act = () => { window.__last = performance.now(); };
const bytesOf = (data) => typeof data === "string" ? new TextEncoder().encode(data)
	: ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
const kindOf = (data) => KINDS[bytesOf(data)[0] & 0x1f] ?? "?";
const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (data) {
	const kind = kindOf(data);
	if (kind !== "ping" && kind !== "pong") { log.push({ dir: "out", kind }); act(); }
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
const watch = () => new MutationObserver(act).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
if (document.documentElement) watch(); else document.addEventListener("readystatechange", watch, { once: true });
})();`;

/** The fixture's ids. */
type Tree = { readonly team: string; readonly team2: string; readonly notes: readonly string[] };

/**
 * A page as Anna at `viewport` over the link above: Team and Team 2 below Pi (Team with a child Project), five notebooks
 * and ten persons in each, Anna in both with the management ticks.
 */
async function annasPage(viewport: Viewport): Promise<{ page: OpenedPage; tree: Tree }> {
	let tree: Tree = { team: "", team2: "", notes: [] };
	const page = await openPage(
		{
			plugins: [],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (r) => {
					const store = await r.get(ThingsStore, {});
					const pi = (await store.workspaces.children.page({ parent: "" }, 1, r)).items[0]!.workspace;
					const make = (workspace: string, name: string) =>
						store.makeWorkspace({ kind: "things.plain", workspace, name, input: {}, by: BY }, r);
					const team = await make(pi, "Team");
					const team2 = await make(pi, "Team 2");
					await make(team, "Project");
					const notes: string[] = [];
					for (let i = 0; i < 5; i++) {
						notes.push(
							await store.make(
								{ kind: "notes.notes", workspace: team, name: `Notebook ${i}`, input: {}, by: BY },
								r,
							),
						);
						await store.make({ kind: "notes.notes", workspace: team2, name: `Other ${i}`, input: {}, by: BY }, r);
					}
					for (let i = 0; i < 10; i++) {
						const person = await store.createPerson({ name: `Person ${i}`, madeBy: BY }, r);
						for (const w of [team, team2]) {
							await store.putParty({ workspace: w, party: { kind: "person", person }, source: BY }, r);
						}
					}
					const anna = await store.createPerson({ name: "Anna", madeBy: BY }, r);
					const party = { kind: "person", person: anna } as const;
					for (const w of [team, team2]) {
						await store.putParty({ workspace: w, party, source: BY }, r);
						const ticks = TICKS.map((tick) => ({ workspace: w, thing: w, party, tick, gives: true }));
						await store.setTicks({ source: BY, ticks }, r);
					}
					tree = { team, team2, notes };
					return { kind: "person", id: anna, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: INSTRUMENT });
	return { page, tree };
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

const click = (selector: string) => `document.querySelector(${JSON.stringify(selector)}).click()`;
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

describe("request waves per open", { skip: BROWSER_SKIP }, () => {
	it("desktop: a workspace 2, a notebook 1 (its reload too), Who may 1, Back 0", async () => {
		const { page, tree } = await annasPage(DESKTOP);
		try {
			const workspace = (w: string) =>
				`location.pathname.includes("${w}") && ${present(`[data-things-what-is-here][data-things-held]`)} && ${present(`[data-things-who-is-here="${w}"][data-things-held]`)} && ${present("[data-things-who-may] [data-things-line]")}`;
			const notebook = `document.body.textContent.includes("No notes yet")`;
			const whoMay = `${present('[data-things-settings="thing"]')} && ${present("[data-things-who-may] [data-things-line]")}`;
			await page.open("/");
			await page.browser.wait(present("[data-switcher]"));
			const seen: Record<string, number> = {};
			seen.switcher = await waves(page, click("[data-switcher]"), present("[data-switcher-root]"));
			seen.team = await waves(page, click(`[data-switcher-root="${tree.team}"]`), workspace(tree.team));
			seen.notebook = await waves(page, click(`[data-things-open="${tree.notes[0]}"]`), notebook);
			seen.menu = await waves(page, click("[data-view-menu]"), present('[data-view-choice="settings"]'));
			seen.whoMay = await waves(page, click('[data-view-choice="settings"]'), whoMay);
			seen.backToNotebook = await waves(page, "history.back()", notebook);
			seen.backToTeam = await waves(page, "history.back()", workspace(tree.team));
			seen.another = await waves(page, click(`[data-things-open="${tree.notes[1]}"]`), notebook);
			// The notebook's address names its view: a reload holds it with the page's first holds.
			seen.reload = await loaded(page, notebook);
			await page.browser.wait(QUIET);
			await page.browser.evaluate("history.back()");
			await page.browser.wait(workspace(tree.team));
			seen.switcher2 = await waves(page, click("[data-switcher]"), present("[data-switcher-root]"));
			seen.team2 = await waves(page, click(`[data-switcher-root="${tree.team2}"]`), workspace(tree.team2));
			// An address naming no view (a typed link): `Locate` decides the view, whose hold names its list: 2.
			seen.typed = await loaded(page, notebook, `/w/${tree.team}/t/${tree.notes[2]}`);
			assert.deepEqual(seen, {
				switcher: 0,
				team: 2,
				notebook: 1,
				menu: 0,
				whoMay: 1,
				// The notebook's Settings face took the lingering notebook naming nothing: its list was let go, so Back to the
				// view follows it again (one wave).
				backToNotebook: 1,
				backToTeam: 0,
				another: 1,
				reload: 1,
				typed: 2,
				switcher2: 0,
				team2: 2,
			});
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("phone: a section 1, a workspace 2, a notebook 1, Back 0", async () => {
		const { page, tree } = await annasPage(PHONE);
		try {
			const general = (w: string, name: string) =>
				`location.pathname.includes("${w}") && document.querySelector('[data-things-settings="workspace"] [data-things-section-fields="general"]')?.textContent.includes(${JSON.stringify(name)})`;
			const notebook = `document.body.textContent.includes("No notes yet")`;
			const toggle = (section: string) => click(`[data-things-section-toggle="${section}"]`);
			await page.open("/");
			await page.browser.wait(present("[data-place]"));
			const seen: Record<string, number> = {};
			seen.places = await waves(page, click("[data-place]"), present("[data-switcher-root]"));
			seen.team = await waves(page, click(`[data-switcher-root="${tree.team}"]`), general(tree.team, "Team"));
			seen.what = await waves(
				page,
				toggle("what"),
				present("[data-things-what-is-here][data-things-held] [data-things-open]"),
			);
			seen.who = await waves(
				page,
				toggle("who"),
				present("[data-things-who-is-here][data-things-held] [data-things-party]"),
			);
			seen.whoMay = await waves(page, toggle("who-may"), present("[data-things-who-may] [data-things-line]"));
			seen.notebook = await waves(page, click(`[data-things-open="${tree.notes[0]}"]`), notebook);
			seen.backToTeam = await waves(page, "history.back()", general(tree.team, "Team"));
			seen.places2 = await waves(page, click("[data-place]"), present("[data-switcher-root]"));
			seen.team2 = await waves(page, click(`[data-switcher-root="${tree.team2}"]`), general(tree.team2, "Team 2"));
			assert.deepEqual(seen, {
				places: 0,
				// The workspace's `Workspace`, then its `Locate` (the crumbs' owner is known once the view is: an address naming
				// no view may resolve to an app) and its parent's `Workspace` (General's Rename and Archive need its ticks, its id
				// from the workspace's `info`).
				team: 2,
				what: 1,
				who: 1,
				whoMay: 1,
				notebook: 1,
				backToTeam: 0,
				places2: 0,
				team2: 2,
			});
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
