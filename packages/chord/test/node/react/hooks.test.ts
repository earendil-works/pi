// Tests of the React bindings (slice 11 §3) in a real browser (Chromium; skipped without one), on the fixture's page:
// `useHold` holds while mounted and releases on unmount, `useWatch` re-renders on change, `useRefState` follows the
// reference's state, `useRegistry` the registry (the panels; a read whose registry changes never shows the one before's
// value, and none for no registry), `usePageState` keeps a value across a remount by another
// component function and starts a new key fresh, `useMessages` re-renders in a language chosen while the page runs,
// half-typed inputs kept, `useEvents` calls the latest listener (also between a commit and its passive effects),
// follows a member change and stops at unmount, `useLive` follows a reference's grant while mounted. `useRegistry` has
// a usable value in its first render, one commit, and otherwise the value once usable, never another registry's or
// host's, across a plugin reload (ERNDL-1744); the first render alone also in Node (server rendering, no browser).
// After a client reload (hot swap; React DOM on jsdom, run with NODE_ENV=production too): a reader that committed a new
// value during the apply, or first after it, renders twice more in commits of its own, so a retired generation's
// component, removed child or language is collected (old and new children, deletion only, a hidden pane, back-to-back
// applies, StrictMode, a render that never committed); nothing more outside an apply, nor for a stable `NaN`; `t` kept from a first render
// renders the current language and keeps none.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import {
	createElement as h,
	type ReactNode,
	StrictMode,
	Suspense,
	startTransition,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import {
	createHost,
	createLanguage,
	defineFacet,
	defineMessages,
	defineRegistry,
	type Host,
	hostLanguage,
	type Language,
	LocaleChoice,
	local,
	method,
	type PluginFacet,
	reloadState,
	str,
} from "../../../src/index.ts";
import { HostProvider, useMessages, usePageState, useRegistry } from "../../../src/react/index.ts";
import { pageState } from "../../../src/surfaces/page-state.ts";
import { applying } from "../../../src/surfaces/reloads.ts";
import { NO_TRANSLATIONS } from "../../../src/surfaces/translations.ts";
import { expectCollected } from "../../support.ts";
import { Browser, CHROMIUM } from "../web/browser.ts";
import { freePort, panelPlugin, signIn, versionedEntry, webApp } from "../web/support.ts";

/** The mode the desk's admission reads, on the server. */
const DeskMode = local("test.desk.mode", { version: 1, params: {}, members: { mode: str(), set: method(str()) } });

/** A server plugin serving the fixture's `Desk`: a reader or an editor by `DeskMode` (`reader` at first), else denied. */
const DESK_PLUGIN: Readonly<Record<string, string>> = {
	"server.ts": [
		'import { allow, defineFacet, deny, hostKind, local, method, remote, str } from "@test/app/v1";',
		'const DeskMode = local("test.desk.mode", { version: 1, params: {}, members: { mode: str(), set: method(str()) } });',
		'const Desk = remote("test.desk", { version: 1, params: {}, hostAddress: () => hostKind("server")(), state: { text: str() }, methods: { write: method(str()) }, ticks: { writer: { gives: ["write"] } } });',
		"export default defineFacet((h) => {",
		"	h.serve(DeskMode, (_params, self) => {",
		'		const mode = self.writable("reader");',
		"		return { mode: self.derive([mode], ([value]) => value), set: async (next) => { mode.set(next); return null; } };",
		"	});",
		"	h.serve(Desk, (_params, _principal, _admitted, self) => {",
		'		const text = self.writable("a desk");',
		"		const shown = self.derive([text], ([value]) => value);",
		"		return { text: shown, write: async (next) => { text.set(next); return null; } };",
		"	}, {",
		"		admit: (_params, _principal, self) => self.derive([self.get(DeskMode, {}).mode], ([mode]) =>",
		'			mode === "reader" ? allow({}) : mode === "editor" ? allow({ granted: ["writer"] }) : deny("no access")),',
		"	});",
		"});",
	].join("\n"),
};

/** The notes plugin's second version: `Notes v2` in `Panels`, and it serves `Late` with `late`. */
const NOTES_SERVING_LATE = [
	'import { defineFacet } from "@test/app/v1";',
	'import { Late, Panels } from "@test/app/v1/web";',
	"export default defineFacet((host, self) => {",
	'	self.contribute(Panels, "Notes v2");',
	"	host.serve(Late, { compose: (table) => table.map(({ value }) => value) });",
	'	self.contribute(Late, "late");',
	"});",
].join("\n");

describe("useRegistry's first render (server rendering, ERNDL-1744)", () => {
	const Names = defineRegistry<string, readonly string[]>("test.names", { version: 1 });
	const Absent = defineRegistry<string, readonly string[]>("test.absent", { version: 1 });

	/** Renders a reader of `R` once, as a first render: its value, or `none`. */
	function Reader(props: { readonly R: typeof Names }) {
		return useRegistry(props.R)?.join("+") ?? "none";
	}

	it("has a usable value; none for a registry nobody serves, before load and after close", async () => {
		const host = createHost({ onError: () => {} });
		const render = (R: typeof Names) => renderToString(h(HostProvider, { host }, h(Reader, { R })));
		expect(render(Names)).toBe("none");
		await host.load(
			[
				{
					name: "@test/names",
					facet: defineFacet((h, self) => {
						h.serve(Names, { compose: (table) => table.map(({ value }) => value) });
						self.contribute(Names, "a");
					}),
				},
			],
			context,
		);
		expect(render(Names)).toBe("a");
		expect(render(Absent)).toBe("none");
		await host.close(context);
		expect(render(Names)).toBe("none");
	});
});

describe.skipIf(CHROMIUM === undefined)("React bindings", () => {
	let browser: Browser;

	beforeAll(async () => {
		browser = await Browser.start();
	});

	afterAll(async () => {
		await browser?.close();
	});

	it("hold while mounted, re-render on change, release on unmount", async () => {
		const { app } = await webApp(await versionedEntry("1"), await freePort(), {
			plugins: { notes: panelPlugin("Notes", "#123456") },
		});
		try {
			await signIn(browser, app.ownerLink());
			// useRegistry: the plugin's panel.
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes"');
			// useRegistry with another registry: never a value of the one before; with none: no value.
			await browser.wait('globalThis.registryRenders.includes("panels:string")');
			await browser.evaluate('globalThis.switchRegistry("parts")');
			await browser.wait(
				'globalThis.registryRenders.some((each) => each.startsWith("parts:") && each !== "parts:none")',
			);
			await browser.evaluate('globalThis.switchRegistry("none")');
			await browser.wait('globalThis.registryRenders.includes("none:none")');
			const renders = await browser.evaluate<string[]>("globalThis.registryRenders");
			expect(renders.filter((each) => each.startsWith("parts:") && each.includes("string"))).toEqual([]);
			expect(renders.filter((each) => each.startsWith("none:") && each !== "none:none")).toEqual([]);
			// useHold + useRefState: the counter held and live.
			await browser.wait('document.getElementById("count")?.dataset.state === "live"');
			expect(await browser.evaluate<string>('document.getElementById("count").textContent')).toBe("0");
			// useWatch: a change re-renders.
			await browser.evaluate('document.getElementById("count").click()');
			await browser.wait('document.getElementById("count").textContent === "1"');
			// Unmounted: the reference is released.
			await browser.evaluate('document.getElementById("toggle").click()');
			await browser.wait('document.getElementById("count") === null && globalThis.counterState() === "ended"');
			// Mounted again: held again.
			await browser.evaluate('document.getElementById("toggle").click()');
			await browser.wait('document.getElementById("count")?.dataset.state === "live"');
		} finally {
			await app.close(context);
		}
	});

	it("useRegistry: a usable value in the first render, else once usable; a reload; another registry or host (ERNDL-1744)", async () => {
		const { app, root } = await webApp(await versionedEntry("1"), await freePort(), {
			plugins: { notes: panelPlugin("Notes", "#123456") },
		});
		const log = () => browser.evaluate<string[]>("globalThis.readerLog");
		const ofMount = async (mount: number) => (await log()).filter((each) => each.split(" ")[1] === String(mount));
		const readers = (specs: readonly { mount: number; R: string; host: string }[]) =>
			browser.evaluate(`globalThis.readers(${JSON.stringify(specs)})`);
		const settled = () => new Promise((resolve) => setTimeout(resolve, 200));
		try {
			await signIn(browser, app.ownerLink());
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes"');
			// Mounted after load: one render, with the value, and one commit.
			await readers([{ mount: 1, R: "panels", host: "page" }]);
			await settled();
			expect(await ofMount(1)).toEqual(["r 1 panels page Notes", "c 1"]);
			// A registry nobody serves yet: none.
			await readers([
				{ mount: 1, R: "panels", host: "page" },
				{ mount: 2, R: "late", host: "page" },
			]);
			await settled();
			expect(await ofMount(2)).toEqual(["r 2 late page none", "c 2"]);
			// A reload recomposes `Panels` and serves `Late`: both mounted readers follow.
			await writeFile(join(root, "notes", "web.ts"), NOTES_SERVING_LATE);
			while (!app.plugins.state.value.dirty.includes("notes"))
				await new Promise((resolve) => setTimeout(resolve, 10));
			await app.applyChanges(context);
			await browser.wait(
				'globalThis.readerLog.includes("r 1 panels page Notes v2") && globalThis.readerLog.includes("r 2 late page late")',
			);
			// A new mount reads the new value in its first render.
			await readers([
				{ mount: 1, R: "panels", host: "page" },
				{ mount: 2, R: "late", host: "page" },
				{ mount: 3, R: "panels", host: "page" },
			]);
			await settled();
			expect(await ofMount(3)).toEqual(["r 3 panels page Notes v2", "c 3"]);
			// The same mount moved to another host, then to another registry: each read at once, never the one before's.
			const before = (await ofMount(1)).length;
			await readers([{ mount: 1, R: "panels", host: "other" }]);
			await settled();
			await readers([{ mount: 1, R: "late", host: "page" }]);
			await settled();
			expect((await ofMount(1)).slice(before)).toEqual([
				"r 1 panels other Other",
				"c 1",
				"r 1 late page late",
				"c 1",
			]);
			// No render ever showed a value of another registry or host.
			const allowed: Record<string, readonly string[]> = {
				"panels page": ["Notes", "Notes v2"],
				"late page": ["none", "late"],
				"panels other": ["Other"],
			};
			for (const entry of await log()) {
				const [kind, , R, host, ...value] = entry.split(" ");
				if (kind === "r") expect(allowed[`${R} ${host}`]).toContain(value.join(" "));
			}
		} finally {
			await app.close(context);
		}
	});

	it("keeps page state across a remount by a new function, a new key starting fresh", async () => {
		const { app } = await webApp(await versionedEntry("1"), await freePort());
		try {
			await signIn(browser, app.ownerLink());
			await browser.evaluate('document.getElementById("note").focus()');
			await browser.type("oat mi");
			await browser.wait('document.getElementById("note").value === "oat mi"');
			await browser.evaluate('void (globalThis.mounted = document.getElementById("note"))');
			// A new component function at the same place: React mounts it anew (a new element), the key keeps the value.
			await browser.evaluate('document.getElementById("remount").click()');
			await browser.wait('document.getElementById("note") !== globalThis.mounted');
			expect(await browser.evaluate<string>('document.getElementById("note").value')).toBe("oat mi");
			// Another key starts at its initial value.
			await browser.evaluate('document.getElementById("remount").click()');
			await browser.wait('document.getElementById("note").dataset.key === "other"');
			expect(await browser.evaluate<string>('document.getElementById("note").value')).toBe("");
			// Back to the first key: still kept.
			await browser.evaluate('document.getElementById("remount").click()');
			await browser.wait('document.getElementById("note").dataset.key === "note"');
			expect(await browser.evaluate<string>('document.getElementById("note").value')).toBe("oat mi");
		} finally {
			await app.close(context);
		}
	});

	it("re-renders messages in a language chosen live, keeping half-typed inputs", async () => {
		const { app } = await webApp(await versionedEntry("1"), await freePort());
		try {
			await signIn(browser, app.ownerLink());
			await browser.wait('document.getElementById("greeting")?.textContent === "Hello, 2 clicks"');
			await browser.evaluate('document.getElementById("draft").focus()');
			await browser.type("oat");
			await browser.evaluate('document.getElementById("note").focus()');
			await browser.type("mi");
			await browser.evaluate('void (globalThis.marked = document.getElementById("draft"))');
			// The owner chooses German: the page's host follows the pick, the greeting re-renders, nothing reloads.
			await app.host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("de", ctx), context, {
				principal: { kind: "owner" },
			});
			await browser.wait('document.getElementById("greeting").textContent === "Hallo, 2 Klicks"');
			expect(await browser.evaluate<string>('document.getElementById("greeting").dataset.locale')).toBe("de");
			expect(await browser.evaluate<string>('document.getElementById("draft").value')).toBe("oat");
			expect(await browser.evaluate<string>('document.getElementById("note").value')).toBe("mi");
			expect(await browser.evaluate<boolean>('document.getElementById("draft") === globalThis.marked')).toBe(true);
		} finally {
			await app.close(context);
		}
	});

	it("calls the latest listener of useEvents, follows its member and stops at unmount", async () => {
		const { app } = await webApp(await versionedEntry("1"), await freePort());
		try {
			await signIn(browser, app.ownerLink());
			await browser.wait('document.getElementById("beats")?.dataset.state === "live"');
			const beats = () => browser.evaluate<string[]>("globalThis.beats");
			await browser.evaluate('globalThis.beat("a", 0)');
			await browser.wait("globalThis.beats.length === 1");
			// A new render's layout effect emits: delivered before its passive effects, to that render's listener. A
			// timer's update is not flushed synchronously, so its passive effects run in a later task.
			await browser.evaluate('void setTimeout(() => globalThis.relabel("second"))');
			await browser.wait("globalThis.beats.length === 2");
			expect(await beats()).toEqual(["first:0", "second:1"]);
			// Another member: the first one's subscription stopped.
			await browser.evaluate("globalThis.switchBeats()");
			await browser.wait('document.getElementById("beats").dataset.member === "b"');
			await browser.evaluate('globalThis.beat("a", 2); globalThis.beat("b", 3)');
			await browser.wait("globalThis.beats.length === 3");
			expect((await beats()).at(-1)).toBe("second:3");
			// Unmounted: nothing more.
			await browser.evaluate("globalThis.toggleBeats()");
			await browser.wait('document.getElementById("beats") === null');
			await browser.evaluate('globalThis.beat("b", 4)');
			await new Promise((resolve) => setTimeout(resolve, 200));
			expect(await beats()).toEqual(["first:0", "second:1", "second:3"]);
		} finally {
			await app.close(context);
		}
	});

	it("reads a reference while it is live, following a change of its grant while mounted (useLive)", async () => {
		const { app } = await webApp(await versionedEntry("1"), await freePort(), { plugins: { desk: DESK_PLUGIN } });
		const admit = (mode: string) =>
			app.host.root(async (ctx) => (await ctx.get(DeskMode, {})).set(mode, ctx), context);
		const mode = (name: string) => `document.getElementById("desk")?.dataset.mode === "${name}"`;
		try {
			await signIn(browser, app.ownerLink());
			await browser.evaluate("globalThis.showDesk()");
			await browser.wait(mode("reader"));
			// A reader's reference is no editor's: the click writes nothing.
			await browser.evaluate('document.getElementById("desk").click()');
			// Another allowed value while the component is mounted: the same reference, now granted `writer` (`write`).
			await admit("editor");
			await browser.wait(mode("editor"));
			expect(await browser.evaluate<string>('document.getElementById("desk").textContent')).toBe("a desk");
			await browser.evaluate('document.getElementById("desk").click()');
			await browser.wait('document.getElementById("desk").textContent === "edited"');
			// Denied: nothing is live. Allowed again as a reader: no `write`.
			await admit("none");
			await browser.wait(mode("none"));
			await admit("reader");
			await browser.wait(mode("reader"));
		} finally {
			await app.close(context);
		}
	});
});

/** A component a plugin contributes: the parts a reader below renders. */
type Part = () => ReactNode;

/** The parts plugins contribute, composed as a list in plugin order. */
const Parts = defineRegistry<Part, readonly Part[]>("test.parts", { version: 1 });

/** Serves `Parts`; the same object at every reload, so the provider never changes. */
const PARTS_PROVIDER: PluginFacet = {
	name: "@test/provider",
	facet: defineFacet((host) => host.serve(Parts, { compose: (table) => table.map(({ value }) => value) })),
};

/** What the page under test shows and how often each component committed. */
type Page = { readonly host: Host; readonly root: Root; readonly commits: Map<string, number> };

/**
 * Generation `n` of the parts plugin, as a script's evaluation makes it: its module state (`token`, weakly in
 * `tokens`) and a component closing over it, contributed to `Parts`.
 */
function partsPlugin(n: number, tokens: Map<number, WeakRef<object>>): PluginFacet {
	const token = { generation: n };
	tokens.set(n, new WeakRef(token));
	const Part = () => h("i", null, `part ${token.generation}`);
	return { name: "@test/parts", facet: defineFacet((_host, self) => self.contribute(Parts, Part)) };
}

/** Reloads `page`'s host with `plugins` beside the provider, as the client applies a set: inside an apply. */
async function apply(page: Page, plugins: readonly PluginFacet[]): Promise<void> {
	await applying(page.host, () => page.host.reload([PARTS_PROVIDER, ...plugins], context));
}

/** Counts `name`'s commits on `page` (a layout effect runs once per commit of its component). */
function useCommits(commits: Map<string, number>, name: string): void {
	useLayoutEffect(() => {
		commits.set(name, (commits.get(name) ?? 0) + 1);
	});
}

/** Renders the parts, each at its place in the list: a part of another generation is another component there. */
function PartsReader(props: { readonly commits: Map<string, number> }) {
	const parts = useRegistry(Parts);
	useCommits(props.commits, "reader");
	return h(
		"div",
		null,
		(parts ?? []).map((Part, index) => h(Part, { key: index })),
	);
}

/** Runs pending work (React's scheduler, Chord's deliveries) until `check` holds: bounded, no fixed wait. */
async function until(check: () => boolean): Promise<void> {
	for (let round = 0; round < 500 && !check(); round++) await new Promise((resolve) => setImmediate(resolve));
	expect(check()).toBe(true);
}

/** Runs pending work for `rounds` rounds: what a settle could still do shows by then. */
async function drain(rounds = 50): Promise<void> {
	for (let round = 0; round < rounds; round++) await new Promise((resolve) => setImmediate(resolve));
}

describe("readers after a client reload (hot swap)", () => {
	let dom: JSDOM;
	let page: Page | undefined;

	beforeEach(() => {
		dom = new JSDOM('<div id="root"></div>');
		Object.assign(globalThis, { window: dom.window, document: dom.window.document });
	});

	afterEach(async () => {
		if (page !== undefined) {
			page.root.unmount();
			// The unmount's passive work runs on React's scheduler, which still needs the window.
			await drain();
			await page.host.close(context);
			page = undefined;
		}
		dom.window.close();
		Reflect.deleteProperty(globalThis, "window");
		Reflect.deleteProperty(globalThis, "document");
	});

	/**
	 * A client host loaded with the provider and `plugins`, rendering `content` (wrapped by `wrap`) once mounted;
	 * `prepare` runs on the host before.
	 */
	async function mount(
		plugins: readonly PluginFacet[],
		content: (commits: Map<string, number>) => ReactNode,
		more: { readonly wrap?: (node: ReactNode) => ReactNode; readonly prepare?: (host: Host) => void } = {},
	): Promise<Page> {
		const host = createHost({ onError: () => {} });
		more.prepare?.(host);
		await host.load([PARTS_PROVIDER, ...plugins], context);
		const wrap = more.wrap ?? ((node: ReactNode) => node);
		const root = createRoot(document.getElementById("root")!);
		const commits = new Map<string, number>();
		root.render(wrap(h(HostProvider, { host }, content(commits))));
		page = { host, root, commits };
		await until(() => (commits.get("reader") ?? 0) > 0);
		return page;
	}

	/** `page`'s reader's commits now. */
	const readerCommits = (page: Page): number => page.commits.get("reader") ?? 0;

	it("renders a reader that changed during an apply twice more: the replaced generation is collected", async () => {
		const tokens = new Map<number, WeakRef<object>>();
		const shown = await mount([partsPlugin(0, tokens)], (commits) => h(PartsReader, { commits }));
		const before = readerCommits(shown);
		await apply(shown, [partsPlugin(1, tokens)]);
		await until(() => document.getElementById("root")!.textContent === "part 1");
		// Its change, then two settling commits, then nothing more.
		await until(() => readerCommits(shown) - before >= 3);
		await drain();
		expect(readerCommits(shown) - before).toBe(3);
		await expectCollected(tokens.get(0)!);
		expect(tokens.get(1)!.deref()).toBeDefined();
	});

	it("settles a removal alone (the removed child is collected) and a reader in a hidden pane", async () => {
		const tokens = new Map<number, WeakRef<object>>();
		const shown = await mount([partsPlugin(0, tokens)], (commits) =>
			h("section", { hidden: true }, h(PartsReader, { commits })),
		);
		await apply(shown, []);
		await until(() => document.getElementById("root")!.textContent === "");
		await expectCollected(tokens.get(0)!);
	});

	it("settles back-to-back applies: only the newest generation stays", async () => {
		const tokens = new Map<number, WeakRef<object>>();
		const shown = await mount([partsPlugin(0, tokens)], (commits) => h(PartsReader, { commits }));
		await apply(shown, [partsPlugin(1, tokens)]);
		await apply(shown, [partsPlugin(2, tokens)]);
		await apply(shown, [partsPlugin(3, tokens)]);
		await until(() => document.getElementById("root")!.textContent === "part 3");
		await expectCollected(tokens.get(0)!, tokens.get(1)!, tokens.get(2)!);
		expect(tokens.get(3)!.deref()).toBeDefined();
	});

	it("settles under StrictMode, without a render loop", async () => {
		const tokens = new Map<number, WeakRef<object>>();
		const shown = await mount([partsPlugin(0, tokens)], (commits) => h(PartsReader, { commits }), {
			wrap: (node) => h(StrictMode, null, node),
		});
		await apply(shown, [partsPlugin(1, tokens)]);
		await until(() => document.getElementById("root")!.textContent === "part 1");
		await expectCollected(tokens.get(0)!);
		const settled = readerCommits(shown);
		await drain();
		expect(readerCommits(shown)).toBe(settled);
	});

	it("settles after a render that never committed (a suspended transition) as after any", async () => {
		const tokens = new Map<number, WeakRef<object>>();
		let suspend: (() => void) | undefined;
		const never = new Promise<never>(() => {});
		/** Suspends forever once asked: a transition rendering it never commits. */
		function Suspender(props: { readonly suspended: boolean }): ReactNode {
			if (props.suspended) throw never;
			return null;
		}
		/** The reader beside a child a transition suspends. */
		function Pane(props: { readonly commits: Map<string, number> }) {
			const [suspended, setSuspended] = useState(false);
			suspend = () => startTransition(() => setSuspended(true));
			return h(Suspense, { fallback: "loading" }, h(PartsReader, props), h(Suspender, { suspended }));
		}
		const shown = await mount([partsPlugin(0, tokens)], (commits) => h(Pane, { commits }));
		const before = readerCommits(shown);
		suspend!();
		await drain();
		// The transition rendered the reader and was thrown away: nothing committed.
		expect(readerCommits(shown)).toBe(before);
		await apply(shown, [partsPlugin(1, tokens)]);
		await until(() => document.getElementById("root")!.textContent === "part 1");
		await expectCollected(tokens.get(0)!);
	});

	it("settles nothing outside an apply, and only the first change after one", async () => {
		/** Shows a page state the test sets. */
		function Note(props: { readonly commits: Map<string, number> }) {
			const [text] = usePageState("note", "");
			useCommits(props.commits, "reader");
			return h("p", null, text);
		}
		const shown = await mount([], (commits) => h(Note, { commits }));
		const committed = async (text: string): Promise<number> => {
			const before = readerCommits(shown);
			pageState(shown.host, "note", "").set(text);
			await until(() => document.getElementById("root")!.textContent === text);
			await drain();
			return readerCommits(shown) - before;
		};
		// No apply yet: one commit per change.
		expect(await committed("a")).toBe(1);
		await apply(shown, []);
		// The first change after an apply ended settles (a restarted object's contributions may come then); the next
		// does not.
		expect(await committed("b")).toBe(3);
		expect(await committed("c")).toBe(1);
		// During an apply every change settles.
		const state = reloadState(shown.host);
		state.set({ revision: state.read().revision + 1, applying: true });
		expect(await committed("d")).toBe(3);
		expect(await committed("e")).toBe(3);
	});

	it("takes a stable NaN as unchanged: no settle loop while an apply is under way", async () => {
		/** Reads a page state of `NaN`, legal page data. */
		function Reader(props: { readonly commits: Map<string, number> }) {
			usePageState("number", Number.NaN);
			useCommits(props.commits, "reader");
			// A guard for the test itself: a loop would end the apply here instead of running forever.
			useLayoutEffect(() => {
				if (readerCommits(page!) === 20) reloadState(page!.host).set({ revision: 2, applying: false });
			});
			return null;
		}
		const shown = await mount([], (commits) => h(Reader, { commits }));
		const state = reloadState(shown.host);
		state.set({ revision: 1, applying: true });
		// The reader renders again during the apply, its value the same.
		shown.root.render(h(HostProvider, { host: shown.host }, h(Reader, { commits: shown.commits })));
		await until(() => readerCommits(shown) >= 2);
		await drain();
		expect(readerCommits(shown)).toBe(2);
	});

	it("renders the current language with a t kept from the first render, and keeps no earlier language", async () => {
		const messages = defineMessages("test.greeting", { en: { hello: "Hello" }, de: { hello: "Hallo" } });
		const languages = new Map<string, WeakRef<Language>>();
		const set = (host: Host, locale: string) => {
			const language = createLanguage(locale, NO_TRANSLATIONS, () => {});
			languages.set(locale, new WeakRef(language));
			hostLanguage(host).set(language);
		};
		let kept: ((key: "hello") => string) | undefined;
		/** Keeps the `t` of its first render. */
		function Greeting(props: { readonly commits: Map<string, number> }) {
			const { t, locale } = useMessages(messages);
			const first = useRef(t);
			kept = first.current;
			useCommits(props.commits, "reader");
			return h("p", { "data-locale": locale }, t("hello"));
		}
		const shown = await mount([], (commits) => h(Greeting, { commits }), { prepare: (host) => set(host, "en") });
		expect(document.getElementById("root")!.textContent).toBe("Hello");
		await applying(shown.host, async () => set(shown.host, "de"));
		await until(() => document.getElementById("root")!.textContent === "Hallo");
		expect(kept!("hello")).toBe("Hallo");
		await expectCollected(languages.get("en")!);
	});
});
