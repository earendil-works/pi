// Which AGENTS.md files there are for one location, found on the server by asking the machines about each candidate,
// never reading one (`AgentsFilesList`'s source, `agents-files-object.ts`). The candidates are the prompt's
// (`project-context.ts`): the server's global folder (`~/.pi/p4` on the server's machine), the location machine's global
// folder when that is another machine than the server's, and every folder from `/` down to the location's folder, each
// with its switch. A folder's file is the first of pi's names that is a file (a link followed); a file of size zero gives
// its folder nothing, and a folder reached twice on one machine counts once. This answers as the prompt's read does but
// for two files nobody writes on purpose: one that can't be read, and one holding only a byte-order mark, both listed
// here and left out of the prompt. Only an absence (not found, no folder, no permission) means "no file": any other
// failure (a lost connection) fails the whole look, so a machine that can't answer never shows as one with fewer files.
// Each path is full, as the prompt names the file.

import type { Context } from "@earendil-works/p4/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/p4/v1/server";
import type { AgentsFileSource } from "./agents-files-list.ts";
import { GLOBAL_FOLDER, NAMES, type WatchTarget } from "./project-context.ts";

/** Where to look: the server's machine and the location's, and the location's folder. */
export type Where = {
	readonly server: ExecutionEnv;
	readonly machine: ExecutionEnv;
	/** Whether the location's machine is the server's (This device): its global file is the server's then. */
	readonly ownMachine: boolean;
	/** A full path on the location's machine. */
	readonly folder: string;
};

/** A file found: its full path, and its switch. */
export type FoundFile = { readonly path: string; readonly source: AgentsFileSource };

/** The files at `at`, in prompt order (see the file's head); rejects when a machine can't answer. */
export async function foundFiles(at: Where, context: Context): Promise<readonly FoundFile[]> {
	const folders = await existing(await candidateFolders(at, context), context);
	const found = await Promise.all(folders.map((folder) => fileIn(folder, context)));
	return found.flatMap((path, i) => (path === undefined ? [] : [{ path, source: folders[i]!.source }]));
}

/**
 * What to watch for the files at `at`, per machine: every candidate folder's file under each of `NAMES`, missing ones
 * too (creating one is a change).
 */
export async function watchTargets(
	at: Where,
	context: Context,
): Promise<{ readonly server: readonly WatchTarget[]; readonly machine: readonly WatchTarget[] }> {
	const folders = await candidateFolders(at, context);
	const targetsOn = async (fs: ExecutionEnv) => {
		const targets: WatchTarget[] = [];
		for (const folder of folders) {
			if (folder.fs !== fs) continue;
			for (const name of NAMES) targets.push({ path: answered(await fs.joinPath([folder.path, name], context)) });
		}
		return targets;
	};
	return { server: await targetsOn(at.server), machine: await targetsOn(at.machine) };
}

/** A folder to look in (its full path), the environment that reads it, and the switch that asks for it. */
type Folder = { readonly fs: ExecutionEnv; readonly path: string; readonly source: AgentsFileSource };

/** The folders a file may be in, in prompt order, each with its switch. */
async function candidateFolders(at: Where, context: Context): Promise<readonly Folder[]> {
	const globalOn = async (fs: ExecutionEnv) => answered(await fs.absolutePath(GLOBAL_FOLDER, context));
	const [serverGlobal, machineGlobal, working] = await Promise.all([
		globalOn(at.server),
		// On the server's own machine its global file is the server's: `serverGlobal` decides it alone.
		at.ownMachine ? undefined : globalOn(at.machine),
		fromRoot(at.machine, at.folder, context),
	]);
	return [
		{ fs: at.server, path: serverGlobal, source: "serverGlobal" },
		...(machineGlobal === undefined
			? []
			: [{ fs: at.machine, path: machineGlobal, source: "machineGlobal" } as const]),
		...working.map((path) => ({ fs: at.machine, path, source: "workingFolder" }) as const),
	];
}

/** `folder` and every folder above it, from the root down to `folder`, each a full path as the machine writes it. */
async function fromRoot(fs: ExecutionEnv, folder: string, context: Context): Promise<readonly string[]> {
	const folders = [folder];
	for (;;) {
		const parent = answered(await fs.joinPath([folders[0]!, ".."], context));
		if (parent === folders[0]) return folders;
		folders.unshift(parent);
	}
}

/**
 * The folders of `folders` that exist, each once: the first of those that are one folder on one machine (the global
 * folder reached again by the walk, or through a link), keeping its path as shown.
 */
async function existing(folders: readonly Folder[], context: Context): Promise<readonly Folder[]> {
	const real = await Promise.all(folders.map(({ fs, path }) => fs.canonicalPath(path, context)));
	const seen = new Map<string, Set<string>>();
	return folders.filter(({ fs }, i) => {
		const path = present(real[i]!);
		if (path === undefined) return false;
		const paths = seen.get(fs.id) ?? new Set<string>();
		if (paths.has(path)) return false;
		seen.set(fs.id, paths.add(path));
		return true;
	});
}

/** `folder`'s file: the full path of the first of `NAMES` that is a file, when it isn't empty; none: `undefined`. */
async function fileIn({ fs, path: folder }: Folder, context: Context): Promise<string | undefined> {
	// Every name asked at once: one round trip to a remote machine, not one per name.
	const asked = await Promise.all(
		NAMES.map(async (name) => {
			const path = answered(await fs.joinPath([folder, name], context));
			return { path, size: await fileSize(fs, path, context) };
		}),
	);
	const first = asked.find((file) => file.size !== undefined);
	return first?.size === undefined || first.size === 0 ? undefined : first.path;
}

/** The size of the file at `path`, through a link; `undefined` when it is no file (missing, a folder, a broken link). */
async function fileSize(fs: ExecutionEnv, path: string, context: Context): Promise<number | undefined> {
	// Resolved first: `fileInfo` doesn't follow a link.
	const real = present(await fs.canonicalPath(path, context));
	const info = real === undefined ? undefined : present(await fs.fileInfo(real, context));
	return info?.kind === "file" ? info.size : undefined;
}

/** What says a path isn't there to look at: every other failure is the machine's. */
const ABSENT: ReadonlySet<FileError["code"]> = new Set(["not_found", "not_directory", "permission_denied"]);

/** `result`'s value; `undefined` for an absence (`ABSENT`); any other failure thrown. */
function present<T>(result: Result<T, FileError>): T | undefined {
	if (result.ok) return result.value;
	if (ABSENT.has(result.error.code)) return undefined;
	throw result.error;
}

/** `result`'s value; any failure thrown (a path that can't even be formed means the machine can't answer). */
function answered<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw result.error;
}
