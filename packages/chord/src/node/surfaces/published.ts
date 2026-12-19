// A client kind's published scripts (slice 11 §1, decisions "Slice 11, P3" and "P5"): what the server serves of the
// kind's plugins, as files under the surface's prefix, and the set its scripts object shows. Each plugin's facet is a
// script that registers itself (`<prefix>plugin/<plugin>.<digest>.js`, its stylesheet beside it), the whole set one
// combined file named by its hash (`<prefix>plugins.<hash>.js`), assets under `<prefix>assets/`; all named by their
// content, served forever. A publication (a rollout shipping the kind) makes one new set when a plugin's script or
// stylesheet changed (a plugin whose new build failed keeps its last script); the files of the last few sets stay
// served for clients that still load them. A plugin's files are encoded once, when it is first published, and shared
// by every set showing it. A position a page's stack names in a kept set's file is looked up in its plugin's sources
// (`pagePosition`): a plugin's own script directly, the combined file through the line its part starts at.

import { createHash } from "node:crypto";
import type { PluginFailure, ReloadReport } from "../../host/index.ts";
import { registeredSource, type ScriptSet } from "../../surfaces/index.ts";
import { splitUrl } from "../http/request.ts";
import type { PluginScript } from "../plugins/index.ts";
import { type PagePosition, type PositionedScript, ScriptPositions } from "./script-positions.ts";
import { CSS, JAVASCRIPT, mimeOf, type ServedFile } from "./served.ts";

/** What a publication changed: the plugins added, changed and removed against the set before, and those that failed. */
export type Publication = {
	readonly plugins: ReloadReport["plugins"];
	readonly failed: readonly PluginFailure[];
};

/** How many sets' files stay served: the current one and the few before it, for clients loading them meanwhile. */
const KEPT_SETS = 4;

/**
 * One plugin's published script: its plugin and digest, its file (the registered script, its source map inline), its
 * text for the combined file (without the source map) and how many lines that is, where its build's output starts on
 * its first line, its stylesheet and assets (kept with the script: a plugin whose next build fails keeps all of them).
 * Made once per digest and stylesheet.
 */
type Published = PositionedScript & {
	readonly digest: string;
	readonly css: string | undefined;
	readonly script: { readonly path: string; readonly file: ServedFile };
	readonly lines: number;
	readonly style: { readonly path: string; readonly file: ServedFile } | undefined;
	readonly assets: readonly { readonly path: string; readonly file: ServedFile }[];
};

/**
 * A kept set: its files by path, its plugins' scripts by their files' paths, and its combined file's path with the line
 * each plugin's part starts at (from 0), in the file's order.
 */
type KeptSet = {
	readonly files: ReadonlyMap<string, ServedFile>;
	readonly scripts: ReadonlyMap<string, Published>;
	readonly combined: { readonly path: string; readonly parts: readonly Part[] };
};

/** A plugin's part of a combined file: the line it starts at (from 0), and its script. */
type Part = { readonly from: number; readonly published: Published };

/** A script's inline source map comment. */
const SOURCE_MAP = /\n\/\/# sourceMappingURL=data:[^\n]*/g;

/** A client kind's published scripts. */
export class PublishedScripts {
	readonly #prefix: string;
	/** The base bundle's hash every set names. */
	readonly #base: string;
	/** The published script of each plugin now, in name order. */
	#current: ReadonlyMap<string, Published> = new Map();
	/** The last `KEPT_SETS` sets, newest last. */
	readonly #sets: KeptSet[] = [];
	#set: ScriptSet | undefined;
	readonly #positions = new ScriptPositions();

	constructor(prefix: string, base: string) {
		this.#prefix = prefix;
		this.#base = base;
	}

	/** The set published now (after the first `publish`). */
	get set(): ScriptSet {
		return this.#set!;
	}

	/** A published file by its path, from the last few sets. */
	file(path: string): ServedFile | undefined {
		for (let index = this.#sets.length - 1; index >= 0; index--) {
			const found = this.#sets[index]!.files.get(path);
			if (found !== undefined) return found;
		}
		return undefined;
	}

	/**
	 * Where position `line`:`column` (from 1, as a page's stack names them) of the file at `url` (a kept set's plugin
	 * script or combined file, its URL as the page loaded it) is in its plugin's sources; `fn`, the frame's function as
	 * the stack names it, is named by the map too. `undefined` for a file of no kept set, a line past every part, or a
	 * position the map covers with no source.
	 */
	pagePosition(url: string, line: number, column: number, fn?: string): PagePosition | undefined {
		const { path } = splitUrl(url);
		for (let index = this.#sets.length - 1; index >= 0; index--) {
			const set = this.#sets[index]!;
			const script = set.scripts.get(path);
			if (script !== undefined) return this.#positions.position(script, line - 1, column - 1, fn);
			if (set.combined.path !== path) continue;
			const part = partAt(set.combined.parts, line - 1);
			return part === undefined
				? undefined
				: this.#positions.position(part.published, line - 1 - part.from, column - 1, fn);
		}
		return undefined;
	}

	/**
	 * Takes `scripts` (the kind's complete set) as the current one: a failed build keeps its plugin's last script. One
	 * new set when any plugin's script or stylesheet changed (its files kept with the last few sets'), else the current
	 * set stays. What changed against the set before.
	 */
	publish(scripts: readonly PluginScript[]): Publication {
		const failed: PluginFailure[] = [];
		const next = new Map<string, Published>();
		for (const { plugin, built } of [...scripts].sort((a, b) => order(a.plugin.name, b.plugin.name))) {
			const kept = this.#current.get(plugin.name);
			if (built.kind === "script") {
				const css = built.css?.text;
				const same = kept !== undefined && kept.digest === built.digest && kept.css === css;
				next.set(
					plugin.name,
					same ? kept : this.#published(plugin.name, built.digest, built.source, css, built.assets),
				);
				continue;
			}
			failed.push({ plugin: plugin.name, error: new Error(built.errors.join("\n")) });
			if (kept !== undefined) next.set(plugin.name, kept);
		}
		const before = this.#current;
		const plugins = {
			added: [...next.keys()].filter((name) => !before.has(name)),
			changed: [...next].filter(([name, now]) => before.has(name) && before.get(name) !== now).map(([name]) => name),
			removed: [...before.keys()].filter((name) => !next.has(name)),
		};
		const changed = plugins.added.length + plugins.changed.length + plugins.removed.length > 0;
		if (this.#set !== undefined && !changed) return { plugins, failed };
		const combined = this.#combinedFile(next);
		this.#current = next;
		this.#sets.push(keptSet(next, combined));
		if (this.#sets.length > KEPT_SETS) this.#sets.shift();
		const entries = [...next].map(([name, { digest, script, style }]) => ({
			name,
			digest,
			url: script.path,
			...(style === undefined ? {} : { css: style.path }),
		}));
		this.#set = { base: this.#base, combined: combined.path, plugins: entries };
		return { plugins, failed };
	}

	/** Plugin `name`'s published script of `digest`: its files encoded once. */
	#published(
		plugin: string,
		digest: string,
		source: string,
		css: string | undefined,
		assets: readonly { readonly name: string; readonly bytes: Uint8Array }[],
	): Published {
		const text = registeredSource(plugin, digest, source);
		// A plugin name (a folder's path, `acme-suite/polls`) as one path segment, its slashes tildes, which no name
		// holds: the set's URLs are looked up as they are, never parsed back.
		const stem = `${this.#prefix}plugin/${plugin.replaceAll("/", "~")}.${digest}`;
		const script = { path: `${stem}.js`, file: { mime: JAVASCRIPT, bytes: new TextEncoder().encode(text) } };
		// Named by its own content too.
		const style =
			css === undefined
				? undefined
				: {
						path: `${stem}.${createHash("sha256").update(css).digest("hex").slice(0, 16)}.css`,
						file: { mime: CSS, bytes: new TextEncoder().encode(css) },
					};
		const files = assets.map((asset) => ({
			path: `${this.#prefix}assets/${asset.name}`,
			file: { mime: mimeOf(asset.name), bytes: asset.bytes },
		}));
		const combined = text.replace(SOURCE_MAP, "");
		return {
			plugin,
			digest,
			css,
			script,
			combined,
			lines: linesOf(combined),
			// The registering call's start before the build's output, on the first line.
			shift: text.indexOf(source),
			style,
			assets: files,
		};
	}

	/**
	 * The combined file of `scripts` (without source maps: a browser reads only one per file, so they would be bytes for
	 * nothing), named by its hash.
	 */
	#combinedFile(scripts: ReadonlyMap<string, Published>): { readonly path: string; readonly file: ServedFile } {
		const body = [...scripts.values()].map(({ combined }) => combined).join("");
		const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
		return {
			path: `${this.#prefix}plugins.${hash}.js`,
			file: { mime: JAVASCRIPT, bytes: new TextEncoder().encode(body) },
		};
	}
}

/**
 * A set kept: its files by path (each plugin's script, stylesheet and assets, the combined file), its scripts by path,
 * and the line each part of its combined file starts at (the parts in the order `#combinedFile` joins them).
 */
function keptSet(
	scripts: ReadonlyMap<string, Published>,
	combined: { readonly path: string; readonly file: ServedFile },
): KeptSet {
	const files = new Map<string, ServedFile>();
	const byPath = new Map<string, Published>();
	const parts: Part[] = [];
	let from = 0;
	for (const published of scripts.values()) {
		const { script, style, assets } = published;
		files.set(script.path, script.file);
		byPath.set(script.path, published);
		if (style !== undefined) files.set(style.path, style.file);
		for (const asset of assets) files.set(asset.path, asset.file);
		parts.push({ from, published });
		from += published.lines;
	}
	files.set(combined.path, combined.file);
	return { files, scripts: byPath, combined: { path: combined.path, parts } };
}

/** How many lines `text` (ending with a line break, as a registered script does) holds. */
function linesOf(text: string): number {
	let lines = 0;
	for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) lines++;
	return lines;
}

/** The part of a combined file holding line `line` (from 0), by the line each part starts at. */
function partAt(parts: readonly Part[], line: number): Part | undefined {
	let low = 0;
	let high = parts.length - 1;
	if (high < 0 || line < 0) return undefined;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (parts[middle]!.from <= line) low = middle;
		else high = middle - 1;
	}
	const part = parts[low]!;
	return line < part.from + part.published.lines ? part : undefined;
}

/** Plugin names in code-unit order: the set's order, the same on every server. */
function order(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
