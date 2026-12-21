// The names a host package exports (decision "A plugin's import of a name its host package lacks fails the build"): a
// plugin build resolves each host package an ES import names to a stub re-exporting these names, the package itself
// still external at runtime, so esbuild refuses an import of a name the package lacks ("No matching export"), naming the
// importing file, its line and the name. The app says where its hosts load the host packages from (`HostResolution`:
// its directory and the conditions its processes run with); the names are read there by bundling the package as the
// page's base build resolves it (a browser adds `module`; no tsconfig), and esbuild's metafile lists an ES module's
// exports. A package whose names are not all static (CommonJS such as React, or an `export *` reaching one) or that
// does not bundle answers none: its imports stay unchecked. A Node host package the app's process loaded itself (its
// server's own instance, the one its hosts' `require` answers) answers its namespace's names, read nowhere: bundling an
// API that re-exports whole packages reads all of them (Pi Roam's `/v1/server`: 1,405 files, about 260 ms at every
// start). Each read is kept for the owner's life (a plugins component's, or one a test harness shares across its
// process's components): a first read's snapshot, as the base it reads only changes with a restart.

import { esbuildBuild } from "../esbuild.ts";

/**
 * Where an app's hosts load its host packages: the app's directory (its own `node_modules` and package name resolve
 * there) and the conditions its server, workers and page base resolve with (`source` in a checkout run from sources;
 * none in an install, which loads the compiled packages).
 */
export type HostResolution = { readonly dir: string; readonly conditions: readonly string[] };

/** The names of the host packages plugin builds import, each read once (see the file's head). */
export class HostExports {
	readonly #resolution: HostResolution;
	/** The Node host packages this process loaded, by specifier: their module namespaces. */
	readonly #loaded: Readonly<Record<string, object>>;
	/** Each read, by platform and package. */
	readonly #read = { node: new Map<string, Read>(), browser: new Map<string, Read>() };

	/**
	 * Over the host packages as `resolution` says the app's hosts load them; a Node host package in `loaded` (this
	 * process's own instance of it, by specifier: an ES module's namespace) answers its namespace's names.
	 */
	constructor(resolution: HostResolution, loaded: Readonly<Record<string, object>> = {}) {
		this.#resolution = resolution;
		this.#loaded = loaded;
	}

	/** Where the names are read: what a build's outcome depends on besides its files (a build cache's key). */
	get resolution(): HostResolution {
		return this.#resolution;
	}

	/** The names `specifier` exports on `platform`; `undefined` when they can't all be known statically. */
	names(specifier: string, platform: "node" | "browser"): Read {
		const reads = this.#read[platform];
		let read = reads.get(specifier);
		if (read === undefined) {
			const loaded =
				platform === "node" && Object.hasOwn(this.#loaded, specifier) ? this.#loaded[specifier] : undefined;
			read =
				loaded === undefined
					? readNames(specifier, platform, this.#resolution)
					: Promise.resolve(new Set(Object.keys(loaded)));
			reads.set(specifier, read);
		}
		return read;
	}
}

/** A read of a host package's names (see `HostExports.names`). */
type Read = Promise<ReadonlySet<string> | undefined>;

/**
 * Bundles `specifier` from `resolution` as its entry and answers the names the entry exports; none when the bundle
 * fails, the entry is no ES module (CommonJS: only `default`), or it re-exports a module whose names are not static
 * (esbuild's `__reExport` helper: an `export *` of CommonJS).
 */
async function readNames(specifier: string, platform: "node" | "browser", { dir, conditions }: HostResolution): Read {
	try {
		const result = await esbuildBuild({
			entryPoints: [specifier],
			absWorkingDir: dir,
			// Nothing is written: the directory only names the output.
			outdir: dir,
			bundle: true,
			format: "esm",
			platform,
			// As the page's base build resolves (`surfaces/bundle.ts`): custom conditions drop esbuild's default `module`,
			// which a browser keeps; no tsconfig.
			conditions: platform === "browser" ? [...conditions, "module"] : [...conditions],
			tsconfigRaw: "{}",
			loader: NOT_CODE,
			write: false,
			metafile: true,
			logLevel: "silent",
		});
		// One entry: one output naming it, its input in the metafile, its script a `.js`.
		const output = Object.values(result.metafile.outputs).find(({ entryPoint }) => entryPoint !== undefined)!;
		if (result.metafile.inputs[output.entryPoint!]!.format !== "esm") return undefined;
		const script = result.outputFiles.find(({ path }) => path.endsWith(".js"))!;
		return script.text.includes("__reExport(") ? undefined : new Set(output.exports);
	} catch {
		// Not bundled here (a file type, a missing optional dependency, no such package): its imports stay unchecked.
		return undefined;
	}
}

/**
 * The files a package's code reads that are no code (stylesheets, images, fonts, media; esbuild drops a `?url`
 * suffix no file has): empty for the read. Another file type fails the read: the package stays unchecked.
 */
const NOT_CODE = Object.fromEntries(
	[
		"css",
		"scss",
		"sass",
		"less",
		"svg",
		"png",
		"jpg",
		"jpeg",
		"gif",
		"webp",
		"avif",
		"ico",
		"bmp",
		"woff",
		"woff2",
		"ttf",
		"otf",
		"eot",
		"wasm",
		"mp3",
		"mp4",
		"webm",
		"wav",
		"txt",
		"md",
		"html",
	].map((extension) => [`.${extension}`, "empty" as const]),
);
