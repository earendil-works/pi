// The notes page's rows (`notes-view.tsx`): a note added leaves every other row's props as they were, the callbacks
// included, so `NoteRow`'s `memo` skips them (cost audit 5; Astra). The view runs with React's own hooks through its
// server renderer, the things layer's `useAction`, `useErrorText` and `useMessageText` as they are, and the rest of the
// page's API stubbed: the props `memo` compares are checked. In a browser (skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`), at both widths, light and dark, on a copy of the plugin that counts each row's renders: with many
// notes loaded, a note the writer adds renders only its row, an edit only that row (moved to the top), a removal none.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { BACKGROUND_CONTEXT as context, NotesKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { transform } from "esbuild";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { BY, closeChecked, type HooksWorld, hooksWorld } from "../../things/test/hooks-world.ts";
import { NotesStore } from "../store.ts";

/** A module of this repository compiled to CommonJS and run with `modules` as what it imports (by specifier). */
async function load(path: string, modules: Record<string, unknown>): Promise<Record<string, unknown>> {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	const { code } = await transform(source, {
		loader: path.endsWith(".tsx") ? "tsx" : "ts",
		format: "cjs",
		jsx: "automatic",
	});
	const module = { exports: {} as Record<string, unknown> };
	vm.runInNewContext(code, { module, exports: module.exports, require: (id: string) => modules[id] ?? {} });
	return module.exports;
}

/** A row's element as `NotesView` draws it: the memo component and its props. */
type RowElement = { readonly props: Record<string, unknown> };

it("a note added leaves every other row's props as they were, its callbacks included (Astra)", async () => {
	const language = { subscribe: () => () => {}, read: () => undefined };
	const web: Record<string, unknown> = {
		useHost: () => ({}),
		useMessages: () => ({ t: (key: string) => key }),
		useWatch: (value: unknown) => value,
		useAgentName: () => "an agent",
		// `contract.web.ts` defines its component tokens when it loads; none is rendered here.
		defineComponent: () => () => null,
	};
	const modules: Record<string, unknown> = {
		react: React,
		"react/jsx-runtime": jsx,
		"@earendil-works/p4/v1": { hostLanguage: () => language, withTicks: (ref: unknown) => ref },
		"@earendil-works/p4/v1/web": web,
	};
	modules["./texts.ts"] = await load("../../things/texts.ts", modules);
	web.useAction = (await load("../../things/contract.web.ts", modules)).useAction;
	const NotesView = (await load("../notes-view.tsx", modules)).NotesView as (props: unknown) => {
		props: { children: ({ type?: unknown; props: { children: RowElement[] } } | undefined)[] };
	};
	const note = { id: "a", text: "a", author: { kind: "server" }, at: 0 };
	// A writer's reference (`withTicks` answers it for both ticks): its list, then the same list with one note added.
	const ref = { list: { rows: [note], moreAfter: false } };
	const seen: Record<string, unknown>[] = [];
	function Page() {
		const [turn, setTurn] = React.useState(0);
		const list = NotesView({ ref }).props.children.find((child) => child?.type === "ul");
		seen.push(list!.props.children[0]!.props);
		if (turn === 0) {
			ref.list = { ...ref.list, rows: [note, { ...note, id: "b" }] };
			setTurn(1);
		}
		return null;
	}
	renderToStaticMarkup(React.createElement(Page));
	assert.equal(seen.length, 2);
	const [before, after] = seen as [Record<string, unknown>, Record<string, unknown>];
	assert.deepEqual(
		Object.keys(before).filter((key) => !Object.is(before[key], after[key])),
		[],
	);
});

/**
 * The notes plugin copied to a temporary directory of its own (named `notes`, as the plugin), its `NoteRow` counting
 * each of its renders by note id into `globalThis.noteRows`: the page has no hook that counts a component's renders,
 * so the test's copy brings one. A splice that finds no anchor fails the test, so the copy never runs uncounted.
 */
async function countedCopy(): Promise<{ readonly dir: string; remove(): Promise<void> }> {
	const root = await mkdtemp(join(tmpdir(), "p4-notes-rows-"));
	const dir = join(root, "notes");
	const plugin = fileURLToPath(new URL("../", import.meta.url));
	// The plugin's files without its tests.
	await cp(plugin, dir, { recursive: true, filter: (source) => relative(plugin, source).split(sep)[0] !== "test" });
	const view = join(dir, "notes-view.tsx");
	const source = await readFile(view, "utf8");
	const anchor = "\tconst [editing, setEditing] = useState<string | undefined>(undefined);\n";
	if (source.split(anchor).length !== 2) throw new Error("notes rows: NoteRow's anchor is not in notes-view.tsx once");
	const counter = "\t((globalThis as { noteRows?: string[] }).noteRows ??= []).push(note.id);\n";
	await writeFile(view, source.replace(anchor, `${anchor}${counter}`));
	return { dir, remove: () => rm(root, { recursive: true, force: true }) };
}

/** The looks the rows are drawn at: the desktop's and the phone's widths, each light and dark. */
const LOOKS: readonly { readonly viewport: Viewport; readonly colorScheme: "light" | "dark" }[] = [
	{ viewport: DESKTOP, colorScheme: "light" },
	{ viewport: DESKTOP, colorScheme: "dark" },
	{ viewport: PHONE, colorScheme: "light" },
	{ viewport: PHONE, colorScheme: "dark" },
];

/** How many notes the notebook has loaded (its first page holds 50). */
const NOTES = 40;

describe("the notes page's rows, in a browser", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		const at = `${look.viewport.phone ? "phone" : "desktop"}, ${look.colorScheme}`;
		it(`with ${NOTES} notes loaded, an add renders only its row, an edit only that row (moved up), a removal none (${at})`, async () => {
			const copy = await countedCopy();
			try {
				const w = await hooksWorld({ plugins: [copy.dir], leaveOut: ["notes"], ...look });
				try {
					await rows(w, look);
				} finally {
					await closeChecked(w);
				}
			} finally {
				await copy.remove();
			}
		});
	}
});

/** The case, on world `w`. */
async function rows(w: HooksWorld, look: (typeof LOOKS)[number]): Promise<void> {
	const notebook = await w.store((s, ctx) =>
		s.make({ kind: NotesKind.name, name: "Plans", workspace: w.team, input: {}, by: BY }, ctx),
	);
	const author = { kind: "person", person: w.anna } as const;
	const ids = await w.page.server.host.root(async (ctx) => {
		const store = await ctx.get(NotesStore, {});
		const made: string[] = [];
		for (let i = 0; i < NOTES; i++) made.push(await store.add({ notebook, text: `note ${i}`, author }, ctx));
		return made;
	}, context);
	await w.locate(w.team, notebook, NotesKind.name);
	await w.probe("view", { w: w.team, t: notebook, part: NotesKind.name });
	const count = (n: number) => w.page.browser.wait(`document.querySelectorAll("[data-host] li").length === ${n}`);
	const first = (text: string) =>
		w.page.browser.wait(`document.querySelector("[data-host] li p")?.textContent === ${JSON.stringify(text)}`);
	const rendered = () => w.value<string[]>("globalThis.noteRows.splice(0)");
	/** The row showing `text`, as a selector of its place. */
	const row = async (text: string) => {
		const place = await w.value<number>(
			`[...document.querySelectorAll("[data-host] li")].findIndex((li) => li.querySelector("p")?.textContent === ${JSON.stringify(text)})`,
		);
		return `[data-host] li:nth-child(${place + 1})`;
	};
	await count(NOTES);
	assert.equal((await rendered()).length, NOTES);
	// Added by the writer in the page: only the new row renders, though the view renders for the call.
	await w.page.browser.type("[data-host] form textarea", "a new note");
	await w.page.browser.click(`[data-host] form button[type="submit"]`);
	await count(NOTES + 1);
	await first("a new note");
	const added = await rendered();
	assert.equal(added.length, 1);
	assert.equal(ids.includes(added[0]!), false, "the new note's row");
	// An edit of "note 10": only its row renders (while edited and once saved), and it moves to the top.
	await w.page.browser.click(`${await row("note 10")} button`);
	await w.page.browser.type("[data-host] li textarea", " edited");
	await w.page.browser.click("[data-host] li textarea + button");
	await first("note 10 edited");
	assert.deepEqual([...new Set(await rendered())], [ids[10]]);
	// A removal of "note 20": no row renders.
	await w.page.browser.click(`${await row("note 20")} button:last-of-type`);
	await count(NOTES);
	assert.deepEqual(await rendered(), []);
	const name = `notes-rows-${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}.png`;
	await w.page.browser.screenshot(join(SHOTS, name));
}
