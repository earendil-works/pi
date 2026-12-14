// The notes page's rows (`notes-view.tsx`) in a browser (skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), at
// both widths, light and dark, on a copy of the plugin that counts each row's renders: with many notes loaded, a note
// the writer adds renders only its row, an edit only that row (moved to the top), a removal only its own row. The same
// rule on page stand-ins, in milliseconds: `notes-view.stand-ins.test.tsx`; here it holds in the page's production build.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, SHOTS } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { LOOKS, type Look } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { NotesKind } from "../contract.ts";
import { NotesStore } from "../store.ts";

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
	const counter = "\t((globalThis as { noteRows?: string[] }).noteRows ??= []).push(note.note);\n";
	await writeFile(view, source.replace(anchor, `${anchor}${counter}`));
	return { dir, remove: () => rm(root, { recursive: true, force: true }) };
}

/** How many notes the notebook has loaded (its first page holds 50). */
const NOTES = 40;

describe("the notes page's rows, in a browser", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		const at = `${look.viewport.phone ? "phone" : "desktop"}, ${look.colorScheme}`;
		it(`with ${NOTES} notes loaded, an add renders only its row, an edit only that row (moved up), a removal only its own (${at})`, async () => {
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
async function rows(w: HooksWorld, look: Look): Promise<void> {
	const { thing: notebook } = await w.page.server.host.root(
		async (ctx) =>
			makeThing(await ctx.get(Things, {}), NotesKind, { name: "Plans", workspace: w.team, input: {}, by: BY }, ctx),
		context,
	);
	const author = { kind: "person", person: w.anna } as const;
	const ids = await w.page.server.host.root(async (ctx) => {
		const store = await ctx.get(NotesStore, {});
		const made: string[] = [];
		for (let i = 0; i < NOTES; i++) made.push(await store.add({ notebook, text: `note ${i}`, author }, ctx));
		return made;
	}, context);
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
	assert.equal(added.length, 1, "only the new row renders");
	assert.equal(ids.includes(added[0]!), false, "the new note's row");
	// An edit of "note 10": only its row renders (while edited and once saved), and it moves to the top.
	await w.page.browser.click(`${await row("note 10")} button`);
	await w.page.browser.type("[data-host] li textarea", " edited");
	await w.page.browser.click("[data-host] li textarea + button");
	await first("note 10 edited");
	assert.deepEqual([...new Set(await rendered())], [ids[10]]);
	// A removal of "note 20": only its own row renders (its Delete's call out, on the row's own action), no other.
	await w.page.browser.click(`${await row("note 20")} button:last-of-type`);
	await count(NOTES);
	assert.deepEqual([...new Set(await rendered())], [ids[20]]);
	const name = `notes-rows-${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}.png`;
	await w.page.browser.screenshot(join(SHOTS, name));
}
