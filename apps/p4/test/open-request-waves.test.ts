// How many request waves each open sends one after another (ERNDL-1476), in a browser over a link delayed 80 ms each
// way, on a quiet fixture: a wave is the requests (`hold`, `follow`, `call`) the page sends before it reads an answer
// to them; a request it sends after reading an answer (`bound`, `state`, `result`, `failed`, `error`, `loading`,
// `gone`) starts the next. It counts what the page waits for its requests' answers, not network round trips: the
// flow-control window's stalls (an `ack`, then the provider's next answer) are not counted, and a page busy rendering
// can split a wave (the reason for the long delay). First-answer guarantees (a hold's follow set in its first live
// state) are pinned by Chord's tests, not here. What it pins: a hold names the followed members its holder reads, so
// its first answer carries them; a held reference keeps following what its holders named until it is released (Back
// holds nothing again); a workspace's address holds its `Workspace` beside `Locate`; a thing's row opens the thing at
// the address naming its view, whose hold leaves with `Locate`. The numbers, desktop and phone, as Anna (in Team and
// Team 2 with the management ticks): a workspace's link 3 (its `Locate` and `Workspace`, then its Settings face's
// lists, then the agent network note atop its Share: the Agent to agent thing in effect found in its list, that thing's
// switches and the name of the place it lives at), its documents' fold and a document's row sheet from its ⋯ 0 (what
// the face holds already), the sheet's Open 2 (the view's hold, then its text opened: a call, once the hold is there),
// a reload of the document's address 2, a typed link to a document naming no view 3 (`Locate`, the view's hold, the
// text), the document's Settings face (its address's `/settings`, moved to in the document) 1, Back to the document
// within the linger 1 (its hold kept, its text opened again: a call is not held), Back to the workspace 1 (the
// document's text session leaves as the view goes: its last word, a call the page doesn't wait on to draw), "+ New
// here" 1 (the place's things list an override kind's offer reads); Pi opens with nothing there, so its places draw
// their own views. Every built-in plugin is in, the coding plugin too: the chrome reads only page-wide holds (the
// `Apps` registry, Pi, `DefaultApp`), so it adds no wave to a reload or a typed link. Copy link's `PublicBase` is held
// once in the page's first wave, never again on opening either document. Counted separately: the defaults commands' one
// `RolePlaces` hold on Anna's loads (`annasLoad`), which draws nothing and may share a wave with the view or send one
// of its own.
// A place's Settings face in the coding app (its piece `~settings`, moved to in the document): a project needs its
// lists, kinds and file policy together in one wave (the Agent to agent things list among them), the agent network
// note atop its Share one more (the thing in effect and its place's name), Back and opening it again none.
// Pi's owner, present in Pi with its seeded session defaults: the page-wide defaults commands list them through
// `PI_WORKSPACE` in the first wave, the defaults thing its row names a wave later (a thing's id comes from its list).
// A switch to another session in the coding app's rail, its worker running and nothing of it held by the page: how many
// round trips of the link pass before the page holds the conversation's `AgentConversation` and before the transcript
// is drawn, by times after the press in round trips (answers arriving one by one split a round trip into waves, so
// waves would count the same round twice). The row's press holds ahead (`preHold`) the address's `Locate`, the
// session's workspace with its row facts (its summary names its main conversation), that conversation and what the
// composer reads first (its choice, the models offered), so the transcript is drawn after one round trip, its
// composer's footer with it; it was four (`Locate`, the agent thing's list, the agent thing for `main`, then the
// conversation), the composer's holds one more after.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PublicBase } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	Place,
	TEST_PLACES,
	thingsStore,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { codingWorld } from "./coding-world.ts";
import { homeFolder } from "./home-folder.ts";
import { floodHeld } from "./page-tools.ts";
import { starterOpensWith } from "./starter-coding.ts";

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
		log.push({ dir: "out", kind, text: kind === "hold" ? new TextDecoder().decode(bytesOf(data)) : "", at: performance.now() });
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
	readonly documents: readonly string[];
};

/**
 * A page as Anna at `viewport` over the link above: Team and Team 2 below Pi (Team with a child Project), five
 * documents and ten persons in each, Anna in both with the management ticks; Pi opening with the coding app, as the
 * coding plugin's starter pass sets it on a fresh Pi.
 */
async function annasPage(viewport: Viewport): Promise<{ page: OpenedPage; tree: Tree }> {
	let tree: Tree = { pi: "", team: "", project: "", team2: "", documents: [] };
	const page = await openPage(
		{
			plugins: [TEST_PLACES],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (r) => {
					const store = await thingsStore(server.host, r);
					const pi = store.pi;
					const make = (workspace: string, name: string) =>
						store.makeWorkspace(
							{
								kind: Place.name,
								workspace: ids.workspace(workspace),
								name,
								input: {},
								by: BY,
							},
							r,
						);
					const team = await make(pi, "Team");
					const team2 = await make(pi, "Team 2");
					// Unlike a plain Place, a project has an ordinary view to enter Settings from.
					const project = await store.makeWorkspace(
						{
							kind: Project.name,
							workspace: team,
							name: "Project",
							input: { folder: await homeFolder(server, "project") },
							by: BY,
						},
						r,
					);
					const documents: string[] = [];
					for (let i = 0; i < 5; i++) {
						documents.push(
							await store.make(
								{
									kind: ids.kind("pi.markdown-documents.document"),
									workspace: team,
									name: `Document ${i}`,
									input: {},
									by: BY,
								},
								r,
							),
						);
						await store.make(
							{
								kind: ids.kind("pi.markdown-documents.document"),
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
					tree = { pi, team, project, team2, documents };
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
	const store = await thingsStore(page.server.host, context);
	await store.setOpensWith({ workspace: ids.workspace(tree.pi), opensWith: null }, context);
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
	return heldPerWave(await b.evaluate<Frame[]>(`window.__frames.slice(${mark})`)).length;
}

/** A frame logged by `INSTRUMENT`: only a hold carries its text; a sent one its time (`at`, the page's clock). */
type Frame = { readonly dir: string; readonly kind: string; readonly text?: string; readonly at?: number };

/** The frames until `shown` and quiet after a reload (`path` none) or a load at `path`. */
async function loaded(page: OpenedPage, shown: string, path?: string): Promise<Frame[]> {
	const b = page.browser;
	await b.wait(QUIET);
	if (path === undefined) await b.reload();
	else await page.open(path);
	await b.wait(shown);
	await b.wait(QUIET);
	return b.evaluate<Frame[]>("window.__frames");
}

/** The places whose defaults the reader may edit, for the defaults commands. */
function defaultsPlaces(frame: Frame): boolean {
	return (
		frame.kind === "hold" &&
		frame.text?.includes("pi.things.role-places") === true &&
		frame.text.includes('"makes":"pi.sessions.defaults"')
	);
}

/**
 * Global's answer says Anna can't edit its defaults. Only then do the commands ask where she can edit some, so an
 * owner who can edit Global's pays for no tree walk. Nothing drawn waits for that hold: it registers handlers for
 * keys and the command menu. Count it apart since it can share a wave with the document or start one of its own.
 */
async function annasLoad(page: OpenedPage, shown: string, path?: string): Promise<number> {
	const frames = await loaded(page, shown, path);
	assert.equal(frames.filter(defaultsPlaces).length, 1, "one list of places for the defaults commands");
	const firstAnswer = frames.findIndex((frame) => frame.dir === "in" && ANSWERS.has(frame.kind));
	assert.ok(firstAnswer >= 0 && frames.findIndex(defaultsPlaces) > firstAnswer, "after the first wave");
	return heldPerWave(frames.filter((frame) => !defaultsPlaces(frame))).length;
}

/** What answers a request: what a request sent after it waited for (an `ack` or an event answers none). */
const ANSWERS: ReadonlySet<string> = new Set(["bound", "state", "result", "failed", "error", "loading", "gone"]);

/** The contracts `frames` held, wave by wave (see the file's head), as `pi.<plugin>.<name>` names. */
function heldPerWave(frames: readonly Frame[]): string[][] {
	const result: string[][] = [];
	let arrived = false;
	for (const frame of frames) {
		if (frame.dir === "in") arrived ||= ANSWERS.has(frame.kind);
		else if (frame.kind === "hold" || frame.kind === "follow" || frame.kind === "call") {
			if (result.length === 0 || arrived) result.push([]);
			arrived = false;
			const contract = frame.kind === "hold" ? /pi\.[a-z-]+\.[a-z.-]+/.exec(frame.text ?? "")?.[0] : undefined;
			result.at(-1)!.push(contract ?? frame.kind);
		}
	}
	return result;
}

const click = (selector: string) => `document.querySelector(${JSON.stringify(selector)}).click()`;
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** A page script: moves the page in this document to `path` (a page expression), as a link the page follows does. */
const moveTo = (path: string) => `history.pushState({ p4entry: crypto.randomUUID() }, "", ${path})`;

/** The address of the workspace at `ids` (from Pi down), with `rest` after it. */
const pathTo = (ids: readonly string[], rest = "") => `/w/${ids.join("/")}${rest}`;

describe("request waves per open", { skip: BROWSER_SKIP }, () => {
	it("desktop: a workspace 3, a document from its row's sheet 2 (its reload too), its Settings 1, Back 1 then 1", async () => {
		const { page, tree } = await annasPage(DESKTOP);
		try {
			await viewOrderAtPi(page, tree);
			const workspace = (w: string) =>
				[
					`location.pathname.endsWith("${w}/settings")`,
					present('[data-things-settings="workspace"] [data-things-list]'),
					present(`[data-things-share="${w}"] [data-things-share-row]`),
				].join(" && ");
			// The view drawn: its text opened.
			const drawn = present("[data-markdown-documents-text]");
			const face = [
				present('[data-things-settings="thing"]'),
				present("[data-things-share] [data-things-share-row]"),
			].join(" && ");
			const team = pathTo([tree.pi, tree.team]);
			await page.open("/");
			await page.browser.wait(present("[data-frame]"));
			const seen: Record<string, number> = {};
			// A workspace's link: its `Locate` and its `Workspace` together, then its face's lists, then the agent network
			// note's thing in effect and its place's name (the thing's id comes from its list).
			seen.link = await annasLoad(page, workspace(tree.team), team);
			// Its documents: one row with their count, folding open in place to what the face holds already.
			seen.list = await waves(
				page,
				click('[data-things-kind-group="pi.markdown-documents.document"]'),
				present(`[data-things-kind-item="${tree.documents[0]}"]`),
			);
			seen.sheet = await waves(
				page,
				click(`[data-things-row-more="${tree.documents[0]}"]`),
				present("[data-things-thing-sheet] [data-things-row-view]"),
			);
			seen.document = await waves(page, click("[data-things-thing-sheet] [data-things-row-view]"), drawn);
			// The document's Settings face, Share's rows.
			seen.face = await waves(page, moveTo(`location.pathname + "/settings"`), face);
			seen.backToDocument = await waves(page, "history.back()", drawn);
			seen.backToTeam = await waves(page, "history.back()", workspace(tree.team));
			// Open a second document in the same page. Copy link shares the page's first hold across both opens.
			const second = pathTo([tree.pi, tree.team], `/t/${tree.documents[1]}?view=pi.markdown-documents.document`);
			seen.second = await waves(page, moveTo(JSON.stringify(second)), drawn);
			const held = heldPerWave(await page.browser.evaluate<Frame[]>("window.__frames"));
			assert.ok(held[0]?.includes(PublicBase.name), "Copy link holds the public base in the first wave");
			assert.equal(held.flat().filter((name) => name === PublicBase.name).length, 1, "one hold across both opens");
			// The document's address names its view: a reload holds it with the page's first holds.
			seen.reload = await annasLoad(page, drawn);
			// An address naming no view (a typed link): `Locate` decides the view, whose hold opens the text: 3.
			seen.typed = await annasLoad(page, drawn, pathTo([tree.pi, tree.team], `/t/${tree.documents[2]}`));
			// "+ New here": the add sheet over what the face holds already (the place's things, its `makes`).
			await page.open(team);
			await page.browser.wait(workspace(tree.team));
			seen.add = await waves(page, click("[data-things-new-here]"), present("[data-things-recommended]"));
			assert.deepEqual(seen, {
				link: 3,
				list: 0,
				sheet: 0,
				document: 2,
				face: 1,
				backToDocument: 1,
				// The document's text session leaves as the view goes (its last word).
				backToTeam: 1,
				second: 2,
				reload: 2,
				typed: 3,
				// What makes offers here and the things list an override kind's offer reads, held once it opens.
				add: 1,
			});
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("phone: a workspace 3, a document from its row's sheet 2, Back 1", async () => {
		const { page, tree } = await annasPage(PHONE);
		try {
			await viewOrderAtPi(page, tree);
			const workspace = (w: string) =>
				[
					`location.pathname.endsWith("${w}/settings")`,
					present('[data-things-settings="workspace"] [data-things-list]'),
					present(`[data-things-share="${w}"] [data-things-share-row]`),
				].join(" && ");
			// The view drawn: its text opened.
			const drawn = present("[data-markdown-documents-text]");
			await page.open("/");
			await page.browser.wait(present("[data-frame]"));
			const seen: Record<string, number> = {};
			seen.link = await annasLoad(page, workspace(tree.team), pathTo([tree.pi, tree.team]));
			seen.list = await waves(
				page,
				click('[data-things-kind-group="pi.markdown-documents.document"]'),
				present(`[data-things-kind-item="${tree.documents[0]}"]`),
			);
			seen.sheet = await waves(
				page,
				click(`[data-things-row-more="${tree.documents[0]}"]`),
				present("[data-things-thing-sheet] [data-things-row-view]"),
			);
			seen.document = await waves(page, click("[data-things-thing-sheet] [data-things-row-view]"), drawn);
			seen.backToTeam = await waves(page, "history.back()", workspace(tree.team));
			assert.deepEqual(seen, { link: 3, list: 0, sheet: 0, document: 2, backToTeam: 1 });
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("request waves of a place's Settings face in the coding app", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`the project's settings load the lists, kinds and file policy together, reopening sends nothing (${form})`, async () => {
			const { page, tree } = await annasPage(viewport);
			try {
				await page.open(pathTo([tree.pi, tree.team, tree.project]));
				await page.browser.wait(present("[data-coding-project]"));
				const b = page.browser;
				await b.wait(QUIET);
				// The project's Settings, the app's piece `~settings`.
				const settings = moveTo('location.pathname + "/-/~settings" + location.search');
				const mark = await b.evaluate<number>(
					`(() => { const at = window.__frames.length; ${settings}; return at; })()`,
				);
				await b.wait(
					`${present('[data-things-settings="workspace"] [data-things-list]')} && ${present(`[data-things-share="${tree.project}"] [data-things-share-row]`)}`,
				);
				await b.wait(QUIET);
				const held = heldPerWave(await b.evaluate(`window.__frames.slice(${mark})`));
				// From a project's ordinary view the face needs the lists, the kinds it groups them by and the locks
				// that decide Hide. None needs another's answer or a hold per ancestor, but the agent network note atop
				// Share: the Agent to agent thing in effect comes from its list, its switches and its place's name after.
				assert.deepEqual(held, [
					[
						"pi.things.things-list",
						"pi.things.invite-links",
						"pi.things.share-list",
						"pi.things.managed-things-list",
						"pi.things.kinds",
						"pi.things.file-policy",
					],
					["pi.agent-to-agent.messages", "pi.things.target-names"],
				]);
				assert.equal(await waves(page, "history.back()", present("[data-coding-project]")), 0);
				assert.equal(await waves(page, settings, present("[data-things-list]")), 0);
				assert.deepEqual(page.browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});

describe("request waves of Global's session defaults", { skip: BROWSER_SKIP }, () => {
	it("lists them in a reload's first wave, their thing in the next (desktop)", async () => {
		const page = await openPage({ plugins: [TEST_PLACES], viewport: DESKTOP, as: owner }, context);
		try {
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: INSTRUMENT });
			await page.open("/");
			await page.browser.wait(present("[data-frame]"));
			const frames = await loaded(page, present("[data-frame]"));
			assert.ok(!frames.some(defaultsPlaces), "no list of places when the owner can edit Global's defaults");
			const held = heldPerWave(frames);
			// The list of Pi's defaults: held by `""`, never by Pi's id, so it waits for no answer.
			const list = frames.filter(
				({ kind, text }) =>
					kind === "hold" && text?.includes("pi.things.things-list") && text.includes("pi.sessions.defaults"),
			);
			assert.deepEqual(
				list.map(({ text }) => text?.includes('"workspace":""')),
				[true],
				'one list of the defaults, at Pi by `""`',
			);
			assert.ok(held[0]?.includes("pi.things.things-list"), "the list in the first wave");
			// The defaults thing its row names: held once, in a wave after the list's, as a thing's id comes from its list
			// (which wave depends on the other holds' answers coming in meanwhile, which start waves of their own).
			assert.equal(held.flat().filter((contract) => contract === "pi.sessions.defaults").length, 1);
			assert.ok(held.findIndex((wave) => wave.includes("pi.sessions.defaults")) > 0, "the thing after the list");
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("request waves of a switch between sessions in the coding app", { skip: BROWSER_SKIP }, () => {
	it("a rail row to a session whose worker runs: its conversation held on the press, drawn after 1 round trip (desktop)", async () => {
		// Its worker idles longer than the case: a switch back finds it running.
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/held-flood"], [], [], 5 * 60_000);
		try {
			const b = w.page.browser;
			await b.call("Page.addScriptToEvaluateOnNewDocument", { source: INSTRUMENT });
			const transcriptOf = (session: string) => present(`[data-coding-session="${session}"] [data-transcript]`);
			// A press, then its click, as a person's: the rail holds ahead on the press.
			const row = (session: string) =>
				`(() => { const link = document.querySelector(${JSON.stringify(`[data-coding-row="${session}"]`)}); link.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, isPrimary: true })); link.click(); })()`;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await b.wait(transcriptOf(w.deployFix));
			// Loose ends' worker started and running, the page holding nothing of it: shown once, left, and its lingering
			// references let go by a flood of others (the linger's cap).
			await b.evaluate(row(w.loose));
			await b.wait(transcriptOf(w.loose));
			await b.evaluate(row(w.deployFix));
			await b.wait(transcriptOf(w.deployFix));
			await b.wait(QUIET);
			await floodHeld(w.page);
			await b.wait(`document.documentElement.dataset.heldFlood === "1"`);
			await b.wait(QUIET);
			const [mark, clicked] = await b.evaluate<[number, number]>(
				`(() => { const at = window.__frames.length; const t = performance.now(); ${row(w.loose)}; return [at, t]; })()`,
			);
			await b.wait(transcriptOf(w.loose));
			const drawn = await b.evaluate<number>("performance.now()");
			await b.wait(QUIET);
			const frames = await b.evaluate<Frame[]>(`window.__frames.slice(${mark})`);
			const hold = frames.find((frame) => frame.kind === "hold" && frame.text?.includes(CONVERSATION));
			assert.ok(hold?.at !== undefined, "the conversation held anew");
			// What the composer reads first is held on the press too: its footer comes with the transcript.
			const heldAt = (contract: string) => {
				const at = frames.find((frame) => frame.kind === "hold" && frame.text?.includes(contract))?.at;
				return at === undefined ? undefined : Math.round((at - clicked) / (2 * DELAY));
			};
			assert.deepEqual(
				{ choice: heldAt("pi.sessions.conversation-choice"), models: heldAt("pi.providers.session-models") },
				{ choice: 0, models: 0 },
			);
			// Times in round trips of the link (its two delays): the hold's rounded, the drawing's whole round trips
			// passed (the server's and the page's own work, well under one, after the last).
			const roundTrip = 2 * DELAY;
			assert.deepEqual(
				{ held: Math.round((hold.at - clicked) / roundTrip), drawn: Math.floor((drawn - clicked) / roundTrip) },
				{ held: 0, drawn: 1 },
				JSON.stringify(heldPerWave(frames)),
			);
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});
});

/** The contract of a session's conversation, its transcript's. */
const CONVERSATION = "pi.sessions.agent-conversation";
