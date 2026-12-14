// Which AGENTS.md files there are for one location, found on the server by asking the machines about each candidate,
// never reading one (`AgentsFilesList`'s source, `agents-files-object.ts`). The candidates are the prompt's
// (`project-context.ts`): the server's global folder (`~/.pi/p4` on the server's machine), the location machine's global
// folder when that is another machine than the server's, and every folder from `/` down to the location's folder, each
// with its switch. A folder's file is the first of pi's names that is a file (a link followed); a file of size zero gives
// its folder nothing. A folder reached twice on one machine (the global folder reached again by the walk, or through a
// link) is listed at each place, marked as one file (`same`): the holder applies the switches first, then keeps the
// first one of a file, as the prompt's read does, and the file is asked about once. This answers as the prompt's read does but
// for two files nobody writes on purpose: one that can't be read, and one holding only a byte-order mark, both listed
// here and left out of the prompt. Only an absence (not found, no folder, no permission) means "no file": any other
// failure (a lost connection) fails the whole look (`machine-paths.ts`), so a machine that can't answer never shows as
// one with fewer files. Each path is full, as the prompt names the file.

import type { Context } from "@earendil-works/p4/v1";
import type { ExecutionEnv } from "@earendil-works/p4/v1/server";
import type { AgentsFileSource, FoundFile } from "./agents-files-list.ts";
import { answered, fromRoot, present } from "./machine-paths.ts";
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

/** The files at `at`, in prompt order (see the file's head); rejects when a machine can't answer. */
export async function foundFiles(at: Where, context: Context): Promise<readonly FoundFile[]> {
	const folders = await existing(await candidateFolders(at, context), context);
	// One question per file: the first folder of each, its name then joined to the others' own paths.
	const names = new Map<number, Promise<string | undefined>>();
	for (const folder of folders) if (!names.has(folder.same)) names.set(folder.same, nameIn(folder, context));
	const found = await Promise.all(
		folders.map(async (folder) => {
			const name = await names.get(folder.same)!;
			if (name === undefined) return undefined;
			return {
				path: answered(await folder.fs.joinPath([folder.path, name], context)),
				source: folder.source,
				same: folder.same,
			};
		}),
	);
	return found.filter((file) => file !== undefined);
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

/**
 * The folders of `folders` that exist, each with which of them are one folder on one machine (`same`: one number per
 * folder, the global folder reached again by the walk or through a link sharing it), keeping each path as shown.
 */
async function existing(
	folders: readonly Folder[],
	context: Context,
): Promise<readonly (Folder & { readonly same: number })[]> {
	const real = await Promise.all(folders.map(({ fs, path }) => fs.canonicalPath(path, context)));
	const seen = new Map<string, Map<string, number>>();
	const found: (Folder & { readonly same: number })[] = [];
	for (const [i, folder] of folders.entries()) {
		const path = present(real[i]!);
		if (path === undefined) continue;
		const ids = seen.get(folder.fs.id) ?? new Map<string, number>();
		seen.set(folder.fs.id, ids);
		const same = ids.get(path) ?? found.length;
		ids.set(path, same);
		found.push({ ...folder, same });
	}
	return found;
}

/** `folder`'s file's name: the first of `NAMES` that is a file, when it isn't empty; none: `undefined`. */
async function nameIn({ fs, path: folder }: Folder, context: Context): Promise<string | undefined> {
	// Every name asked at once: one round trip to a remote machine, not one per name.
	const asked = await Promise.all(
		NAMES.map(async (name) => {
			const path = answered(await fs.joinPath([folder, name], context));
			return { name, size: await fileSize(fs, path, context) };
		}),
	);
	const first = asked.find((file) => file.size !== undefined);
	return first?.size === undefined || first.size === 0 ? undefined : first.name;
}

/** The size of the file at `path`, through a link; `undefined` when it is no file (missing, a folder, a broken link). */
async function fileSize(fs: ExecutionEnv, path: string, context: Context): Promise<number | undefined> {
	// Resolved first: `fileInfo` doesn't follow a link.
	const real = present(await fs.canonicalPath(path, context));
	const info = real === undefined ? undefined : present(await fs.fileInfo(real, context));
	return info?.kind === "file" ? info.size : undefined;
}
