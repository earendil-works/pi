// The names a host package exports (decision "A plugin's import of a name its host package lacks fails the build"): a
// plugin build resolves each host package it imports to a stub re-exporting these names, the package itself still
// external at runtime, so esbuild refuses an import of a name the package lacks ("No matching export"), naming the
// importing file, its line and the name. The names are read by bundling the package as the app loads it (from the
// app's API directory under its conditions, else from the importing file's directory): esbuild's metafile lists an ES
// module's exports. A package whose names are not all static (CommonJS such as React, or an `export *` reaching one) or
// that does not bundle answers none: its imports stay unchecked, as before. One read per package and place for the
// life of the owner (a plugins component; a build without one reads for itself).

import type { Plugin as EsbuildPlugin } from "esbuild";
import { esbuildBuild } from "../esbuild.ts";

/** Where a host package's names are read: the directory it resolves from, the build's platform, the conditions. */
export type HostPlace = {
	readonly dir: string;
	readonly platform: "node" | "browser";
	readonly conditions: readonly string[];
};

/** The names of the host packages plugin builds import, each read once (see the file's head). */
export class HostExports {
	/** Each read, by package and place (`keyOf`). */
	readonly #read = new Map<string, Promise<ReadonlySet<string> | undefined>>();

	/** The names `specifier` exports as it resolves at `place`; `undefined` when they can't all be known statically. */
	names(specifier: string, place: HostPlace): Promise<ReadonlySet<string> | undefined> {
		const key = keyOf(specifier, place);
		let read = this.#read.get(key);
		if (read === undefined) {
			read = readNames(specifier, place);
			this.#read.set(key, read);
		}
		return read;
	}
}

/** The key of a read: the package, the directory, the platform and the conditions. */
function keyOf(specifier: string, { dir, platform, conditions }: HostPlace): string {
	return JSON.stringify([specifier, dir, platform, conditions]);
}

/**
 * Bundles `specifier` from `place` as its entry and answers the names the entry exports; none when the bundle fails,
 * the entry is no ES module (CommonJS: only `default`), or it re-exports a module whose names are not static (esbuild's
 * `__reExport` helper: an `export *` of CommonJS).
 */
async function readNames(specifier: string, place: HostPlace): Promise<ReadonlySet<string> | undefined> {
	try {
		const result = await esbuildBuild({
			entryPoints: [specifier],
			absWorkingDir: place.dir,
			// Nothing is written: the directory only names the output.
			outdir: place.dir,
			bundle: true,
			format: "esm",
			platform: place.platform,
			conditions: [...place.conditions],
			write: false,
			metafile: true,
			logLevel: "silent",
			plugins: [NOT_CODE],
		});
		const output = Object.values(result.metafile.outputs).find(({ entryPoint }) => entryPoint !== undefined);
		if (output === undefined || result.metafile.inputs[output.entryPoint!]?.format !== "esm") return undefined;
		const script = result.outputFiles.find(({ path }) => path.endsWith(".js"));
		if (script === undefined || script.text.includes("__reExport(")) return undefined;
		return new Set(output.exports);
	} catch {
		// Not bundled here (a file type, a missing optional dependency, no such package): its imports stay unchecked.
		return undefined;
	}
}

/**
 * The files a package's code reads that are no code (stylesheets, images, fonts, media, `?url` assets): empty for the
 * read. Another file type fails the read: the package stays unchecked.
 */
const NOT_CODE: EsbuildPlugin = {
	name: "chord-host-exports-not-code",
	setup: (builder) => {
		builder.onResolve({ filter: /\?/ }, (args) => ({ path: args.path, namespace: "chord-not-code" }));
		builder.onLoad({ filter: /.*/, namespace: "chord-not-code" }, () => ({ contents: "", loader: "empty" }));
		builder.onLoad(
			{
				filter:
					/\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|eot|wasm|mp3|mp4|webm|wav|txt|md|html)$/,
			},
			() => ({ contents: "", loader: "empty" }),
		);
	},
};
