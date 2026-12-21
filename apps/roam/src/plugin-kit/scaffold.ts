// `pi-roam plugin new`'s writing (writing-plugins.md, step 1): a plugin repository in a new folder, all of it or
// nothing. The files are staged in a folder of the parent's own, the target is claimed by `mkdir` and the staging
// folder renamed onto it, so a target is never replaced, two scaffolds of one target never both succeed, and a failure
// leaves only what this call made, removed. A target inside a plugin root is refused: it would be a plugin of that
// root.

import { lstat, mkdir, mkdtemp, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { invalid } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import {
	appendedPath,
	lastName,
	type MadePlugin,
	type NewPluginArgs,
	parentPath,
	pathBelow,
} from "@earendil-works/pi-roam/v1";
import { normalPath } from "../api/v1/shared/full-paths.ts";
import { type FolderPath, mintedFolder } from "../api/v1/shared/ids.ts";
import { placedFolder } from "../placed-folder.ts";
import { parseSource } from "../plugin-sources/source.ts";
import { newPluginProblems } from "./input.ts";
import {
	derivedTitle,
	type PiRoamSource,
	RECIPE_FILES,
	RECIPE_FOLDER,
	type RecipeFile,
	repositoryFiles,
} from "./templates.ts";

/**
 * Writes a plugin repository for `request` against the Pi Roam in `roam` (its version, its shipped rc-counter), `~/`
 * read in `home` (This device's home): all of it or nothing. Refuses as `newTarget` does, and a target someone made
 * meanwhile. Answers the target's real path and the files written, relative and sorted.
 */
export async function scaffoldPlugin(
	request: NewPluginArgs,
	home: string,
	roam: PiRoamSource,
	avoid: readonly string[],
	context: Context,
): Promise<MadePlugin> {
	const target = await newTarget(request, home, avoid, context);
	const parent = parentPath(target)!;
	const files = repositoryFiles(
		{ name: request.name, title: request.title ?? derivedTitle(request.name), description: request.description },
		roam,
		await recipeOf(roam.root),
	);
	const staging = await mkdtemp(join(parent, ".pi-roam-new-"));
	let claimed = false;
	try {
		for (const [path, text] of files) {
			await mkdir(dirname(join(staging, path)), { recursive: true });
			await writeFile(join(staging, path), text);
		}
		context.abortSignal?.throwIfAborted();
		// POSIX's `rename` replaces an empty folder, so `mkdir` claims the name first; Windows' refuses any existing
		// target, so `rename` alone publishes there.
		if (process.platform !== "win32") {
			await mkdir(target).catch((error: NodeJS.ErrnoException) => {
				throw error.code === "EEXIST" ? taken(target) : error;
			});
			claimed = true;
		}
		await rename(staging, target).catch((error: NodeJS.ErrnoException) => {
			// ENOTEMPTY: someone wrote into the claimed folder meanwhile; EEXIST, EPERM: Windows' existing target.
			throw ["ENOTEMPTY", "EEXIST", "EPERM"].includes(error.code ?? "") ? taken(target) : error;
		});
	} catch (error) {
		await rm(staging, { recursive: true, force: true });
		// Only a folder this call claimed, and only while still empty: `rmdir` refuses one someone wrote into, kept.
		if (claimed) await rmdir(target).catch(() => undefined);
		throw error;
	}
	// Published: made whatever the caller's context says now. The target is the placed parent and a plain name this call
	// made, so it is spelled as the disk spells it.
	return { folder: target, files: [...files.keys()] };
}

/**
 * Where `request` would make its repository, the parent placed on this machine (`~/` read in `home`): refused
 * (`invalid("args", …)`) for `newPluginProblems`, a parent that isn't a folder, a target inside one of the plugin roots
 * `avoid` (real paths: `pluginRootsToAvoid`) or holding one not made yet, a target a plugin source's text can't name
 * exactly (it is installed as one), and any existing target (a file, a folder, a link, empty or not). What `pi-roam
 * plugin new` checks before it asks a Pi or writes, and the scaffold before it stages.
 */
export async function newTarget(
	request: NewPluginArgs,
	home: string,
	avoid: readonly string[],
	context: Context,
): Promise<FolderPath> {
	const problems = newPluginProblems(request);
	if (problems.length > 0) throw invalid("args", problems.join("; "));
	const typed = request.folder.startsWith("~/")
		? appendedPath(home, request.folder.slice(2))
		: normalPath(request.folder);
	// `newPluginProblems` took a full path or `~/…`, and `home` is a full path.
	const parent = await placedParent(parentPath(typed!)!, context);
	const target = appendedPath(parent, lastName(typed!))!;
	const root = avoid.find((each) => pathBelow(each, target) !== undefined || pathBelow(target, each) !== undefined);
	if (root !== undefined)
		throw invalid(
			"args",
			`${target} is in or holds the plugin root ${root}: new makes a plugin as a source in a folder of its own, so ` +
				"pick a folder outside the plugin roots (a folder you put in ~/.config/pi/plugins yourself is loaded by Apply)",
		);
	const minted = mintedFolder(target);
	const source = parseSource(`dir:${target}`, undefined);
	if (!minted.ok || source.kind !== "dir" || source.path !== target)
		throw invalid("args", `${JSON.stringify(target)} can't be named exactly as a plugin source: pick a plainer name`);
	if (await exists(target)) throw taken(target);
	return minted.value;
}

/** The parent folder `path` placed on this machine; refused when it is missing or no folder. */
async function placedParent(path: string, context: Context): Promise<string> {
	const placed = await placedFolder(new NodeExecutionEnv({ cwd: "/" }), path, context);
	if (placed.ok) return placed.value;
	const why =
		placed.error.code === "not_directory"
			? "is no folder"
			: placed.error.code === "not_found"
				? "does not exist"
				: placed.error.message;
	throw invalid("args", `the parent folder ${path} ${why}: new makes the last folder only`);
}

/** Whether anything is at `path`: a file, a folder, a link (followed or not). */
async function exists(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}

/** The recipe's files as the Pi Roam at `root` ships them. */
async function recipeOf(root: string): Promise<Record<RecipeFile, string>> {
	const texts = await Promise.all(RECIPE_FILES.map((file) => readFile(join(root, RECIPE_FOLDER, file), "utf8")));
	return Object.fromEntries(RECIPE_FILES.map((file, at) => [file, texts[at]!])) as Record<RecipeFile, string>;
}

/** The refusal of an existing target. */
function taken(target: string) {
	return invalid("args", `${target} already exists: new makes a new folder`);
}
