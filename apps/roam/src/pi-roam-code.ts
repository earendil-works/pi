// Where Pi Roam's code is on this machine, for agents writing a plugin (the docs plugin names it in their prompt and
// its list): the built-in plugins and the API as source in Pi Roam's package folder, and the type declarations of
// Chord, Durable and pi-ai, each package found as Node finds it from that folder (a checkout's workspace link followed
// to the package's own folder). Resolved once at load, alike in every process of an install: the server's and its
// workers'. Pi Roam's folder is the one of the manifest nearest above this module, wherever it lies (a checkout's
// `src/`, a bundle in `dist/`, the API compiled into `dist/src/`), not `install.ts`'s: that one is the command's
// bundle's alone.

import { readFileSync, realpathSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { dirname, join } from "node:path";

/** Pi Roam's code on this machine, each a folder's full path. */
export type PiRoamCode = {
	/** Pi Roam's package folder: a checkout's `apps/roam`, or the installed package. */
	readonly root: string;
	/** The built-in plugins, as source. */
	readonly plugins: string;
	/** The API plugins import (`@earendil-works/pi-roam/v1*`), as source. */
	readonly api: string;
	/** The page's base, as source. */
	readonly web: string;
	/** Chord's type declarations (`.d.ts`). */
	readonly chord: string;
	/** Chord's docs. */
	readonly chordDocs: string;
	/** Durable's type declarations (`.d.ts`). */
	readonly durable: string;
	/** pi-ai's type declarations (`.d.ts`). */
	readonly ai: string;
};

/** Pi Roam's code on this machine, from Pi Roam's package folder: the one holding this module. */
export const PI_ROAM_CODE: PiRoamCode = piRoamCodeAt(ownFolder());

/** Pi Roam's package folder, its real path: the folder of the manifest nearest above this module. */
function ownFolder(): string {
	const manifest = findPackageJSON(import.meta.url);
	// This module ships inside Pi Roam's package, so a manifest is always above it.
	if (manifest === undefined) throw new Error("pi-roam: no package.json above Pi Roam's own module");
	return realpathSync(dirname(manifest));
}

/** The code of the Pi Roam package at `root` (its real path), its packages resolved from there. */
export function piRoamCodeAt(root: string): PiRoamCode {
	const from = join(root, "package.json");
	const chord = packageFolder("@earendil-works/chord", from);
	return {
		root,
		plugins: join(root, "plugins"),
		api: join(root, "src", "api"),
		web: join(root, "src", "web"),
		chord: typesFolder(chord),
		chordDocs: join(chord, "docs"),
		durable: typesFolder(packageFolder("@earendil-works/pi-durable", from)),
		ai: typesFolder(packageFolder("@earendil-works/pi-ai", from)),
	};
}

/** Package `name`'s folder as Node resolves it from file `from`, its links followed. */
function packageFolder(name: string, from: string): string {
	const manifest = findPackageJSON(name, from);
	// Pi Roam depends on each of them: a missing one is a broken install, which fails the start here.
	if (manifest === undefined) throw new Error(`pi-roam: ${name} is not installed beside ${dirname(from)}`);
	return realpathSync(dirname(manifest));
}

/** The folder of the type declarations package folder `folder` names in its manifest's `types`. */
function typesFolder(folder: string): string {
	// A file of the install: a trust boundary, checked for the one field read.
	const { types } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { types?: unknown };
	if (typeof types !== "string") throw new Error(`pi-roam: the package at ${folder} names no types`);
	return dirname(join(folder, types));
}
