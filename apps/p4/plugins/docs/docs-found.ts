// The docs the docs plugin serves, found at each call: the base's shipped docs (`pi:<topic>`). Nothing is kept: a doc
// edited shows at the next call. A doc is read only by an id the finding resolves, never by a path the caller gives;
// every file goes through the base's plugin-file reader. Paths go only to agents with Work on This device.

import { ChordError, type Context, invalid, type PluginText, type UnshownWhy } from "@earendil-works/p4/v1";
import {
	type FileStat,
	readShippedDoc,
	SHIPPED_DOCS,
	type ShippedDoc,
	statShippedDoc,
} from "@earendil-works/p4/v1/server";
import { headOf, outlineOf, partOf, partsOf, sectionOf, treeOf } from "./doc-text.ts";
import type { DocId, DocOutline, DocRow, DocsList, DocText } from "./own.ts";
import { DOCS_LIST, DOCS_READ } from "./tool-names.ts";

/** What a read asks: the doc, and optionally a section and a part of it. */
export type ReadArgs = { readonly doc: DocId; readonly section?: string; readonly part?: number };

/** Lists the docs: the base's in their reading order. `work`: paths shown. */
export async function listDocs(work: boolean, context: Context): Promise<DocsList> {
	const base: DocRow[] = [];
	for (const shipped of SHIPPED_DOCS) base.push(await shippedRow(shipped, work, context));
	return { base };
}

/** Bytes of a doc's start read for its title and summary. */
const HEAD_BYTES = 8 * 1024;

/** Bytes per token, as p4's docs count a doc's size (docs/README.md). */
const BYTES_PER_TOKEN = 3.5;

/** A shipped doc's row: its title and summary from its head, its size from its file. */
async function shippedRow({ topic, whole }: ShippedDoc, work: boolean, context: Context): Promise<DocRow> {
	const doc = shippedId(topic);
	const stat = await statShippedDoc(topic, context);
	if (stat.kind !== "file") return { kind: "unreadable", doc, why: statWhy(stat) };
	const head = await readShippedDoc(topic, context, HEAD_BYTES);
	if (head.kind !== "text") return { kind: "unreadable", doc, why: textWhy(head) };
	return {
		kind: "doc",
		doc,
		...headOf(head.text, doc),
		tokens: Math.ceil(stat.size / BYTES_PER_TOKEN),
		whole,
		...(work ? { path: stat.path } : {}),
	};
}

/**
 * Doc `doc`'s text, or one section's (a section-only doc only by section), or one part of either. `work`: its path
 * shown.
 */
export async function readDoc({ doc, section, part }: ReadArgs, work: boolean, context: Context): Promise<DocText> {
	const shipped = resolve(doc);
	if (section === undefined && !shipped.whole)
		throw invalid(
			"args",
			`docs: ${doc} is read by section: ${DOCS_READ}({ doc: "${doc}", outline: true }) lists them`,
		);
	const text = await shippedText(shipped, context);
	const tree = treeOf(text);
	const span = section === undefined ? undefined : sectionOf(tree, section, shipped.whole);
	const answered = span === undefined ? text : text.slice(span.start, span.end);
	const piece =
		part === undefined ? { text: answered, parts: partsOf(answered), part: 0 } : { ...partOf(answered, part), part };
	const path = work ? await shippedPath(shipped, context) : undefined;
	return {
		kind: "text",
		doc,
		title: headOf(text, doc).title,
		...(span === undefined ? {} : { section: span.key }),
		chars: answered.length,
		part: piece.part,
		parts: piece.parts,
		text: piece.text,
		...(path === undefined ? {} : { path }),
	};
}

/** Page `page` (1 when none) of doc `doc`'s outline: its headings with their keys and sizes. */
export async function outlineDoc(
	{ doc, page }: { readonly doc: DocId; readonly page?: number },
	context: Context,
): Promise<DocOutline> {
	const shipped = resolve(doc);
	const text = await shippedText(shipped, context);
	return { ...outlineOf(doc, headOf(text, doc).title, treeOf(text), shipped.whole, page ?? 1), doc };
}

/** The base's docs' ids: `pi:<topic>`. No plugin is named `pi` (names.md), so they never meet a plugin's. */
const BASE_PREFIX = "pi:";

/** A shipped doc's id. */
function shippedId(topic: string): DocId {
	return `${BASE_PREFIX}${topic}` as DocId;
}

/** The doc `doc` names, or the refusal naming a near id (one `.` for `:` or back) when there is one. */
function resolve(doc: DocId): ShippedDoc {
	const shipped = doc.startsWith(BASE_PREFIX) ? find(doc) : undefined;
	if (shipped !== undefined) return shipped;
	const near = [doc.replace(":", "."), doc.replace(".", ":")].find(
		(id) => id !== doc && id.startsWith(BASE_PREFIX) && find(id) !== undefined,
	);
	throw invalid(
		"args",
		`docs: no doc "${doc}"${near === undefined ? "" : ` (did you mean "${near}"?)`}: ${DOCS_LIST} lists the docs`,
	);
}

/** The shipped doc of id `doc` (`pi:<topic>`). */
function find(doc: string): ShippedDoc | undefined {
	return SHIPPED_DOCS.find(({ topic }) => shippedId(topic) === doc);
}

/** A shipped doc's whole text, or why it can't be read. */
async function shippedText({ topic }: ShippedDoc, context: Context): Promise<string> {
	const read = await readShippedDoc(topic, context);
	if (read.kind === "text") return read.text;
	if (read.kind === "none") throw new ChordError({ code: "gone", message: `docs: ${shippedId(topic)} is gone` });
	throw new ChordError({
		code: "unavailable",
		message: `docs: ${shippedId(topic)}: ${unshownWords(read.why, read.bytes)}`,
	});
}

/** A shipped doc's file, when it is one now. */
async function shippedPath({ topic }: ShippedDoc, context: Context): Promise<string | undefined> {
	const stat = await statShippedDoc(topic, context);
	return stat.kind === "file" ? stat.path : undefined;
}

/** Why a file isn't listed, in words naming no path. */
function statWhy(stat: Exclude<FileStat, { kind: "file" }>): string {
	return stat.kind === "none" ? "not there" : unshownWords(stat.why, stat.bytes);
}

/** Why a file's text isn't shown, in words naming no path. */
function textWhy(text: Exclude<PluginText, { kind: "text" }>): string {
	return text.kind === "none" ? "not there" : unshownWords(text.why, text.bytes);
}

/** Why a file isn't shown, in words, with its size where known. */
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
