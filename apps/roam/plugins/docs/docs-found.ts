// The docs the docs plugin serves, found at each call: the base's shipped docs (`pi:<topic>`), then every chosen
// plugin's README (its name) and `docs/<topic>.md` (`<name>:<topic>`), on or off, from the last judged discovery's
// rows. Nothing is kept: a doc edited, added or removed shows at the next call, no apply needed. A doc is read only by
// an id the finding resolves, never by a path the caller gives; every file goes through the base's plugin-file reader.
// Paths, and where Pi Roam's code is, go only to agents with Work on This device.

import {
	ChordError,
	type Context,
	invalid,
	type PluginManifestV2,
	type PluginName,
	type PluginRowV2,
	type PluginText,
	type UnshownWhy,
} from "@earendil-works/pi-roam/v1";
import type { PluginEntryState } from "@earendil-works/pi-roam/v1/control";
import {
	type FileStat,
	listPluginTopics,
	PI_ROAM_CODE,
	type PluginFile,
	type PluginLocation,
	type PluginRows,
	type PluginTextAt,
	pluginTopicNames,
	readPluginFile,
	readPluginFileAt,
	readShippedDoc,
	readShippedDocAt,
	SHIPPED_DOCS,
	type ShippedDoc,
	statPluginFile,
	statShippedDoc,
} from "@earendil-works/pi-roam/v1/server";
import { headOf, outlineOf, partOf, partsOf, sectionOf, treeOf } from "./doc-text.ts";
import type { DocId, DocOutline, DocRow, DocsList, DocText, PluginDocs } from "./own.ts";
import { DOCS_LIST, DOCS_READ } from "./tool-names.ts";

/** What a read asks: the doc, and optionally a section and a part of it. */
export type ReadArgs = { readonly doc: DocId; readonly section?: string; readonly part?: number };

/** The plugins as the docs see them: the rows and lookups, and each chosen row's state on the Plugins page. */
export type FoundPlugins = { readonly rows: PluginRows; stateOf(row: PluginRowV2): PluginEntryState };

/**
 * Lists the docs: the base's in their reading order, then every chosen plugin whose name starts with `prefix` (all
 * without), by name. `work`: paths shown, and where Pi Roam's code is.
 */
export async function listDocs(
	plugins: FoundPlugins,
	prefix: string | undefined,
	work: boolean,
	context: Context,
): Promise<DocsList> {
	const base: DocRow[] = [];
	for (const doc of SHIPPED_DOCS) {
		const found = shippedDoc(doc);
		const row = await rowOf(found, await found.stat(context), work, context);
		if (row !== undefined) base.push(row);
	}
	const listed: PluginDocs[] = [];
	for (const chosen of chosenPlugins(plugins.rows, prefix)) {
		// A plugin without README or `docs/` opens nothing, so the reader's own checks never see a Stop.
		context.abortSignal?.throwIfAborted();
		listed.push(await pluginDocs(plugins, chosen, work, context));
	}
	return { base, plugins: listed, ...(work ? { root: PI_ROAM_CODE } : {}) };
}

/** A doc found: its id, whether it is read whole, how to stat and read it, and its title and summary. */
type Found = {
	readonly doc: DocId;
	readonly whole: boolean;
	/** A README's words are its plugin's manifest's, a shipped doc's its list's if it has some; any other's its head's. */
	readonly named: Words | undefined;
	stat(context: Context): Promise<FileStat>;
	/** Its first `HEAD_BYTES`, for its title and summary. */
	head(context: Context): Promise<PluginText>;
	/** Its whole text and the path it was read at, from one open. */
	text(context: Context): Promise<PluginTextAt>;
};

/** A doc's title and summary. */
type Words = { readonly title: string; readonly summary: string };

/** The base's docs' ids: `pi:<topic>`. No plugin is named `pi` (names.md), so they never meet a plugin's. */
const BASE_PREFIX = "pi:";

/** A shipped doc, read through the base's list. */
function shippedDoc({ topic, whole, listed }: ShippedDoc): Found {
	return {
		doc: `${BASE_PREFIX}${topic}` as DocId,
		whole,
		named: listed,
		stat: (context) => statShippedDoc(topic, context),
		head: (context) => readShippedDoc(topic, context, HEAD_BYTES),
		text: (context) => readShippedDocAt(topic, context),
	};
}

/** Bytes of a doc's start read for its title and summary. */
const HEAD_BYTES = 8 * 1024;

/** Bytes per token, as Pi Roam's docs count a doc's size (docs/README.md). */
const BYTES_PER_TOKEN = 3.5;

/**
 * `found`'s row from `stat`: its title and summary from its source or its head, its size from its file; why it can't
 * be read; none when it is not there (a README a plugin has none of, a topic removed since its listing).
 */
async function rowOf(found: Found, stat: FileStat, work: boolean, context: Context): Promise<DocRow | undefined> {
	if (stat.kind === "none") return undefined;
	if (stat.kind === "unshown") return { kind: "unreadable", doc: found.doc, why: unshownWords(stat.why, stat.bytes) };
	let words = found.named;
	if (words === undefined) {
		const head = await found.head(context);
		if (head.kind === "none") return undefined;
		if (head.kind === "unshown")
			return { kind: "unreadable", doc: found.doc, why: unshownWords(head.why, head.bytes) };
		words = headOf(head.text, found.doc);
	}
	return {
		kind: "doc",
		doc: found.doc,
		...words,
		tokens: Math.ceil(stat.size / BYTES_PER_TOKEN),
		whole: found.whole,
		...(work ? { path: stat.path } : {}),
	};
}

/** A chosen plugin: its row and its manifest. */
type Chosen = { readonly row: PluginRowV2; readonly manifest: PluginManifestV2 };

/**
 * The chosen plugins (on or off; refused and shadowed folders have no name of their own) whose name starts with
 * `prefix`, by name.
 */
function chosenPlugins(rows: PluginRows, prefix: string | undefined): Chosen[] {
	const chosen: Chosen[] = [];
	for (const row of rows.all)
		if (row.verdict.kind === "chosen" && row.manifest !== null)
			if (prefix === undefined || row.manifest.name.startsWith(prefix)) chosen.push({ row, manifest: row.manifest });
	return chosen.sort((a, b) => (a.manifest.name < b.manifest.name ? -1 : a.manifest.name > b.manifest.name ? 1 : 0));
}

/** A chosen plugin as listed: its manifest's words, its state, its folder with Work, its README and its topics. */
async function pluginDocs(plugins: FoundPlugins, chosen: Chosen, work: boolean, context: Context): Promise<PluginDocs> {
	const { row, manifest } = chosen;
	const docs: DocRow[] = [];
	const location = plugins.rows.location(row.plugin, row.root);
	if (location !== undefined) {
		const readme = readmeDoc(manifest, location);
		const readmeRow = await rowOf(readme, await readme.stat(context), work, context);
		if (readmeRow !== undefined) docs.push(readmeRow);
		for (const { topic, stat } of await listPluginTopics(location, context)) {
			const topicRow = await rowOf(topicDoc(manifest, location, topic), stat, work, context);
			if (topicRow !== undefined) docs.push(topicRow);
		}
	}
	return {
		plugin: manifest.name,
		title: manifest.title,
		description: manifest.description,
		state: plugins.stateOf(row),
		...(work ? { folder: row.dir } : {}),
		docs,
	};
}

/** A plugin's README: its id the plugin's name, its title and summary the manifest's (bounded as `SUMMARY_CHARS`). */
function readmeDoc(manifest: PluginManifestV2, location: PluginLocation): Found {
	const named = { title: manifest.title, summary: manifest.description };
	return fileDoc(manifest.name as string as DocId, location, { kind: "readme" }, named);
}

/** A plugin's topic `topic`: `<name>:<topic>`. */
function topicDoc(manifest: PluginManifestV2, location: PluginLocation, topic: string): Found {
	return fileDoc(`${manifest.name}:${topic}` as DocId, location, { kind: "topic", topic }, undefined);
}

/** A plugin's file as a doc. */
function fileDoc(doc: DocId, location: PluginLocation, file: PluginFile, named: Words | undefined): Found {
	return {
		doc,
		whole: true,
		named,
		stat: (context) => statPluginFile(location, file, context),
		head: (context) => readPluginFile(location, file, context, HEAD_BYTES),
		text: (context) => readPluginFileAt(location, file, context),
	};
}

/**
 * Doc `doc`'s text, or one section's (a section-only doc only by section), or one part of either. `work`: its path
 * shown.
 */
export async function readDoc(
	rows: PluginRows,
	{ doc, section, part }: ReadArgs,
	work: boolean,
	context: Context,
): Promise<DocText> {
	const found = await resolve(rows, doc, context);
	if (section === undefined && !found.whole)
		throw invalid(
			"args",
			`docs: ${doc} is read by section: ${DOCS_READ}({ doc: "${doc}", outline: true }) lists them`,
		);
	const { text, path } = await wholeText(found, context);
	const span = section === undefined ? undefined : sectionOf(treeOf(text), section, found.whole);
	const answered = span === undefined ? text : text.slice(span.start, span.end);
	const piece =
		part === undefined ? { text: answered, parts: partsOf(answered), part: 0 } : { ...partOf(answered, part), part };
	return {
		kind: "text",
		doc,
		title: found.named?.title ?? titleOf(text, doc),
		...(span === undefined ? {} : { section: span.key }),
		chars: answered.length,
		part: piece.part,
		parts: piece.parts,
		text: piece.text,
		...(work && path !== undefined ? { path } : {}),
	};
}

/** Page `page` (1 when none) of doc `doc`'s outline: its headings with their keys and sizes. */
export async function outlineDoc(
	rows: PluginRows,
	{ doc, page }: { readonly doc: DocId; readonly page?: number },
	context: Context,
): Promise<DocOutline> {
	const found = await resolve(rows, doc, context);
	const { text } = await wholeText(found, context);
	const title = found.named?.title ?? titleOf(text, doc);
	return { ...outlineOf(doc, title, treeOf(text), found.whole, page ?? 1), doc };
}

/** A doc's title from its head (the start `headOf` reads in a listing), not its whole text. */
function titleOf(text: string, doc: DocId): string {
	return headOf(text.slice(0, HEAD_BYTES), doc).title;
}

/**
 * The doc `doc` names now, or the refusal naming a near id (one `.` for `:` or back) when one names a doc that is there
 * (a README a plugin has none of is no near id).
 */
async function resolve(rows: PluginRows, doc: DocId, context: Context): Promise<Found> {
	const found = await lookUp(rows, doc, context);
	if (found !== undefined) return found;
	let near: string | undefined;
	for (const id of nearIds(doc)) {
		const candidate = near === undefined ? await lookUp(rows, id, context) : undefined;
		if (candidate !== undefined && (await candidate.stat(context)).kind !== "none") near = id;
	}
	throw invalid(
		"args",
		`docs: no doc "${doc}"${near === undefined ? "" : ` (did you mean "${near}"?)`}: ${DOCS_LIST} lists the docs`,
	);
}

/**
 * The doc `doc` names: a shipped one by its topic; a chosen plugin's README by its name, or one of its topics when its
 * `docs/` lists that exact name now (so an unlisted spelling never opens, also on a case-insensitive disk).
 */
async function lookUp(rows: PluginRows, doc: string, context: Context): Promise<Found | undefined> {
	if (doc.startsWith(BASE_PREFIX)) {
		const shipped = SHIPPED_DOCS.find(({ topic }) => `${BASE_PREFIX}${topic}` === doc);
		return shipped === undefined ? undefined : shippedDoc(shipped);
	}
	const colon = doc.indexOf(":");
	const name = colon === -1 ? doc : doc.slice(0, colon);
	// A lookup key: text no row holds as its name finds none.
	const row = rows.byName(name as PluginName);
	const location = row === undefined ? undefined : rows.location(row.plugin, row.root);
	if (row === undefined || row.manifest === null || location === undefined) return undefined;
	if (colon === -1) return readmeDoc(row.manifest, location);
	const topic = doc.slice(colon + 1);
	const listed = (await pluginTopicNames(location, context)).includes(topic);
	return listed ? topicDoc(row.manifest, location, topic) : undefined;
}

/** Ids one slip away from `doc`: its first `:` as `.`, its first or last `.` as `:`. */
function nearIds(doc: string): string[] {
	const last = doc.lastIndexOf(".");
	const ids = [
		doc.replace(":", "."),
		doc.replace(".", ":"),
		last === -1 ? doc : `${doc.slice(0, last)}:${doc.slice(last + 1)}`,
	];
	return [...new Set(ids)].filter((id) => id !== doc);
}

/**
 * A doc's whole text and the path it was read at, or why it can't be read (gone since it was resolved, or not
 * shown).
 */
async function wholeText(
	found: Found,
	context: Context,
): Promise<{ readonly text: string; readonly path: string | undefined }> {
	const { text: read, path } = await found.text(context);
	if (read.kind === "text") return { text: read.text, path };
	if (read.kind === "none") throw new ChordError({ code: "gone", message: `docs: ${found.doc} is gone` });
	throw new ChordError({ code: "unavailable", message: `docs: ${found.doc}: ${unshownWords(read.why, read.bytes)}` });
}

/** Why a file isn't shown, in words naming no path, with its size where known. */
function unshownWords(why: UnshownWhy, bytes: number | null): string {
	const size = bytes === null ? "" : ` (${bytes} bytes)`;
	switch (why) {
		case "too_large":
			return `too large to read${size}`;
		case "not_utf8":
			return `not UTF-8 text${size}`;
		case "not_a_file":
			return "not a file";
		case "outside":
			return "outside its folder";
		case "unreadable":
			return "can't be read";
	}
}
