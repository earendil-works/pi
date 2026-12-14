// The docs the identity plugin serves: each plugin's `README.md` and its `docs/<topic>.md`, found in the plugin's folder
// (its root joined with its path, as discovery found it) at each call. Nothing is kept: a doc edited or a plugin added
// shows at the next call. A doc is read only by an id the finding answered, never by a path the caller gives.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { invalid, type PluginPath, type PluginRow } from "@earendil-works/p4/v1";
import type { DocId, DocRow, DocsList, DocText, PluginRoots } from "./own.ts";
import { DOCS_LIST } from "./tool-names.ts";

/** A doc file found: its id, and its path on the server's machine. */
type DocFile = { readonly doc: DocId; readonly path: string };

/** Bytes per token, as p4's docs count a doc's size. */
const BYTES_PER_TOKEN = 3.5;

/** Lists the docs of `rows`' plugins: each with its title, summary and size; the plugins with none; and `roots`. */
export async function listDocs(rows: readonly PluginRow[], roots: PluginRoots): Promise<DocsList> {
	const { files, undocumented } = await docFiles(rows);
	const docs: DocRow[] = [];
	for (const { doc, path } of files) {
		const text = await readFile(path, "utf8");
		docs.push({ doc, ...headOf(text, doc), tokens: Math.ceil(Buffer.byteLength(text) / BYTES_PER_TOKEN) });
	}
	return { docs, undocumented, roots };
}

/** Reads doc `doc` of `rows`' plugins whole; refuses an id no plugin has, saying where the ids are. */
export async function readDoc(rows: readonly PluginRow[], doc: DocId): Promise<DocText> {
	const file = (await docFiles(rows)).files.find((found) => found.doc === doc);
	if (file === undefined) throw invalid("args", `identity: no doc "${doc}": ${DOCS_LIST} lists the docs`);
	const text = await readFile(file.path, "utf8");
	return { doc, title: headOf(text, doc).title, text };
}

/** A plugin's own doc, and the folder of its topics. */
const README = "README.md";
const TOPICS = "docs";

/**
 * Every doc file of `rows`' plugins, in plugin order: a plugin's `README.md` first (its id the plugin's path), then its
 * `docs/*.md` by name (`<plugin>:<topic>`); and the plugins with none.
 */
async function docFiles(rows: readonly PluginRow[]): Promise<{ files: DocFile[]; undocumented: PluginPath[] }> {
	const files: DocFile[] = [];
	const undocumented: PluginPath[] = [];
	for (const { plugin, root } of [...rows].sort((a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0))) {
		const folder = join(root, plugin);
		const own: DocFile[] = [];
		if ((await entries(folder)).includes(README)) own.push({ doc: docId(plugin), path: join(folder, README) });
		for (const name of (await entries(join(folder, TOPICS))).filter((entry) => entry.endsWith(".md")).sort())
			own.push({ doc: docId(`${plugin}:${name.slice(0, -".md".length)}`), path: join(folder, TOPICS, name) });
		if (own.length === 0) undocumented.push(plugin);
		files.push(...own);
	}
	return { files, undocumented };
}

/** The names in folder `folder`; none when it is missing (a plugin without docs). */
async function entries(folder: string): Promise<string[]> {
	try {
		return await readdir(folder);
	} catch (error) {
		// The plugin's folder is outside input: a folder that is not there (or a file) means no docs.
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "ENOTDIR") return [];
		throw error;
	}
}

/** `id` as a doc's id: minted here only, from a plugin's path and a file name the finding read. */
function docId(id: string): DocId {
	return id as DocId;
}

/** A doc's title (its first line's `# ` heading, else `doc`) and summary (the paragraph right after it, on one line). */
function headOf(text: string, doc: DocId): { title: string; summary: string } {
	const lines = text.split(/\r?\n/);
	const heading = lines[0]?.startsWith("# ") === true ? lines[0].slice(2).trim() : undefined;
	let at = heading === undefined ? 0 : 1;
	while (at < lines.length && lines[at]!.trim() === "") at++;
	const paragraph: string[] = [];
	// A paragraph of text only: a heading, a list, a table or code right after the title is no summary.
	if (!/^\s*(#|[-*+] |\d+\. |\||```|>)/.test(lines[at] ?? ""))
		for (; at < lines.length && lines[at]!.trim() !== ""; at++) paragraph.push(lines[at]!.trim());
	return { title: heading ?? doc, summary: paragraph.join(" ") };
}
