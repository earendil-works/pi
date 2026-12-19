// Test support for positions in published scripts (`published.test.ts`, `script-positions.test.ts`): a web plugin built
// as an app builds it (minified, its source map inline), and a published file run as a page runs it (V8, the file's URL
// as its name), so a case reads the frames a page's stack would name.

import { runInNewContext } from "node:vm";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { buildFacet, discoverPlugins, type PluginScript } from "../../../src/node/plugins/index.ts";
import { HOST_PACKAGES, KINDS, tempRoot, writePlugin } from "../plugins/support.ts";

/** Where the test's page is: a published file's URL is this origin and its path. */
export const ORIGIN = "https://pi.test";

/**
 * Plugin `name`'s web facet, built: `TitleBarView` (line 3 of `web.ts`) reads `count.toFixed()` of its props, so it
 * throws given none; the facet's `run` calls it from `web.ts`'s line 6. `extra` goes after it (another digest).
 */
export async function throwingPlugin(name: string, extra = ""): Promise<PluginScript> {
	const root = await tempRoot();
	await writePlugin(root, name, {
		"web.ts": [
			"// A view that throws without a count.",
			"export function TitleBarView(props: { count?: number }): string {",
			"\treturn props.count!.toFixed();",
			"}",
			"export default {",
			"\tsetup: () => {}, run: (props: { count?: number }) => TitleBarView(props),",
			`\textra: ${JSON.stringify(extra)},`,
			"};",
		].join("\n"),
	});
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	const plugin = plugins[0]!;
	const built = await buildFacet(
		plugin,
		"web",
		{ hostPackages: Object.keys(HOST_PACKAGES), platform: "browser" },
		context,
	);
	if (built.kind === "failed") throw new Error(built.errors.join("\n"));
	return { plugin, built };
}

/** A frame of a page's stack: its function as named there, its file's URL, its line and column (from 1). */
export type Frame = { readonly fn: string; readonly url: string; readonly line: number; readonly column: number };

/**
 * The frames in `text` (a published file at `path`) of the error plugin `plugin`'s `run` throws, run as a page runs
 * the file: each registered script's facet taken, then `run` called with no props.
 */
export function framesOf(text: string, path: string, plugin: string): Frame[] {
	const facets = new Map<string, { readonly run: (props: object) => void }>();
	const register = (name: string, _digest: string, run: (r: unknown, m: { exports: unknown }, e: unknown) => void) => {
		const module = { exports: {} as unknown };
		run(() => undefined, module, module.exports);
		facets.set(name, (module.exports as { default: { run: (props: object) => void } }).default);
	};
	runInNewContext(text, { chordFacet: register }, { filename: `${ORIGIN}${path}` });
	try {
		facets.get(plugin)!.run({});
	} catch (error) {
		return [...(error as Error).stack!.matchAll(FRAME)].map(([, fn, url, line, column]) => ({
			fn: fn!,
			url: url!,
			line: Number(line),
			column: Number(column),
		}));
	}
	throw new Error(`${plugin}'s run did not throw`);
}

/** A stack line of a named function in a file at a URL. */
const FRAME = /at (\S+) \((https:\/\/[^\s)]+):(\d+):(\d+)\)/g;

/** A published file's text. */
export function textOf(bytes: Uint8Array): string {
	return new TextDecoder().decode(bytes);
}
