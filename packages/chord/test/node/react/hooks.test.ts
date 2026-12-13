// Tests of the React bindings (slice 11 §3) in a real browser (Chromium; skipped without one), on the fixture's page:
// `useHold` holds while mounted and releases on unmount, `useWatch` re-renders on change, `useRefState` follows the
// reference's state, `useRegistry` the registry (the panels; a read whose registry changes never shows the one before's
// value, and none for no registry), `usePageState` keeps a value across a remount by another
// component function and starts a new key fresh, `useMessages` re-renders in a language chosen while the page runs,
// half-typed inputs kept, `useEvents` calls the latest listener (also between a commit and its passive effects),
// follows a member change and stops at unmount, `useLive` follows a reference's grant while mounted. `useRegistry` has
// a usable value in its first render, one commit, and otherwise the value once usable, never another registry's or
// host's, across a plugin reload (ERNDL-1744); the first render alone also in Node (server rendering, no browser).

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { createHost, defineFacet, defineRegistry, LocaleChoice, local, method, str } from "../../../src/index.ts";
import { HostProvider, useRegistry } from "../../../src/react/index.ts";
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
