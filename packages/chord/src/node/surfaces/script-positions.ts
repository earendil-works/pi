// Positions in published plugin scripts (decision "Page positions in published scripts"): where a position a page's
// stack names in a plugin's registered script is in the plugin's sources, through the script's inline source map. A
// map is parsed at the first position looked up in its script, as `mapStack` parses a server's or a worker's, and kept
// while its script is (a `WeakMap` keyed by the script's published entry): most scripts never have a position looked up.

import type { SourceMap, SourceMapping } from "node:module";
import { inlineSourceMap } from "../plugins/stack.ts";
import type { ServedFile } from "./served.ts";

/** Where a page's position in a published plugin script is in the plugin's sources; lines and columns from 1. */
export type PagePosition = {
	/** The plugin's name (Chord's: its folder's path). */
	readonly plugin: string;
	/** The file, relative to the plugin's directory (`web.tsx`, `../shared/rows.ts`), as its source map names it. */
	readonly source: string;
	readonly line: number;
	readonly column: number;
	/**
	 * The original name the map gives: given the frame's function (`fn`), its name at its declaration; without, the
	 * identifier's at the position; none where the map has none.
	 */
	readonly name?: string;
};

/**
 * A published script as positions are looked up in it: its plugin, its text as the combined file holds it (`combined`:
 * no source map, the same lines as its own file's), its own file (its map inline, decoded only when the map is first
 * parsed), and where its build's output starts on its first line (`shift`, after the registering call's start).
 */
export type PositionedScript = {
	readonly plugin: string;
	readonly combined: string;
	readonly script: { readonly file: ServedFile };
	readonly shift: number;
};

/** A script's parsed map and its text's line starts, both made at its first lookup. */
type Parsed = { readonly map: SourceMap | undefined; readonly starts: readonly number[] };

/** The positions of published scripts, each script's map parsed at its first lookup and kept while the script is. */
export class ScriptPositions {
	readonly #parsed = new WeakMap<PositionedScript, Parsed>();

	/**
	 * Where position `line`:`column` (from 0) of `script` is in its plugin's sources; `fn`, the frame's function as the
	 * stack names it (minified), named by the map at its nearest whole-word occurrence at or before the position (its
	 * declaration). `undefined` where the map covers no source there.
	 */
	position(script: PositionedScript, line: number, column: number, fn?: string): PagePosition | undefined {
		const { map, starts } = this.#parsedOf(script);
		const entry = map?.findEntry(line, generated(script, line, column));
		// Node's `findEntry()` answers `{}` where no mapping covers the position.
		if (entry === undefined || !("originalSource" in entry)) return undefined;
		const name = fn === undefined ? originalName(entry) : this.#nameOf(script, map!, starts, line, column, fn);
		return {
			plugin: script.plugin,
			source: entry.originalSource.split("\\").join("/"),
			line: entry.originalLine + 1,
			column: entry.originalColumn + 1,
			...(name === undefined ? {} : { name }),
		};
	}

	/** The original name of identifier `fn` at its nearest whole-word occurrence at or before `line`:`column`. */
	#nameOf(
		script: PositionedScript,
		map: SourceMap,
		starts: readonly number[],
		line: number,
		column: number,
		fn: string,
	): string | undefined {
		const text = script.combined;
		let at = (starts[line] ?? text.length) + column;
		while (at >= 0) {
			at = text.lastIndexOf(fn, at);
			if (at < 0) return undefined;
			if (!IDENTIFIER.test(text[at - 1] ?? "") && !IDENTIFIER.test(text[at + fn.length] ?? "")) break;
			at--;
		}
		if (at < 0) return undefined;
		const found = lineOf(starts, at);
		const entry = map.findEntry(found, generated(script, found, at - starts[found]!));
		return "originalSource" in entry ? originalName(entry) : undefined;
	}

	/** `script`'s map and line starts, made at its first lookup. */
	#parsedOf(script: PositionedScript): Parsed {
		let parsed = this.#parsed.get(script);
		if (parsed === undefined) {
			parsed = {
				map: mapOf(new TextDecoder().decode(script.script.file.bytes)),
				starts: lineStarts(script.combined),
			};
			this.#parsed.set(script, parsed);
		}
		return parsed;
	}
}

/** The source map inline in a registered script's text (its comment on its own line, before the closing call). */
function mapOf(text: string): SourceMap | undefined {
	const at = text.lastIndexOf(MAP_COMMENT);
	return at < 0 ? undefined : inlineSourceMap(text.slice(at, text.indexOf("\n", at)));
}

/** How a script's inline source map comment starts. */
const MAP_COMMENT = "//# sourceMappingURL=";

/** A mapping's original name: Node's `findEntry()` answers it, which the Node types this package builds with lack. */
function originalName(entry: SourceMapping): string | undefined {
	return (entry as SourceMapping & { readonly name?: string }).name;
}

/** A character of an identifier: what a whole-word occurrence of a name has on neither side. */
const IDENTIFIER = /^[\w$]$/;

/** Column `column` of `line` in `script`'s build output: its first line starts after the registering call's start. */
function generated(script: PositionedScript, line: number, column: number): number {
	return line === 0 ? column - script.shift : column;
}

/** Where each line of `text` starts. */
function lineStarts(text: string): number[] {
	const starts = [0];
	for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
	return starts;
}

/** The line holding offset `at`, by its start. */
function lineOf(starts: readonly number[], at: number): number {
	let low = 0;
	let high = starts.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (starts[middle]! <= at) low = middle;
		else high = middle - 1;
	}
	return low;
}
