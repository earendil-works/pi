// The AGENTS.md files kind's prompt sections, `project_context_<n>`: one per `AGENTS.md` file, in file order, as the
// worker's loads keep them per location (`loads.ts`: watched, read once and again after a change), so an edited file
// reaches the next request and re-sends only its own section. The nearest AGENTS.md files thing the agent holds
// decides which files, by its switches, in this order: the server's global file (`serverGlobal`: the file of
// `~/.pi/p4` on the machine the server and this worker run on, read here directly); the hands' global file
// (`machineGlobal`: the same folder's through the request's environment, `~` that machine's home, resolved by the
// environment), only when the hands are another machine (their files another namespace than the server's): on This
// device it is the server's file, which `serverGlobal` alone decides; then from `/` down to the working folder
// (`workingFolder`), each folder's file, through the request's environment. A folder's file is the first of pi's names
// that reads: `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` (`NAMES`). A name that can't be
// read as a text file (missing, a folder, unreadable) gives way to the next; a file whose text is empty gives its
// folder nothing; a byte-order mark is dropped; a folder reached twice on one machine (the same real path: the working
// folder at or below `~/.pi/p4`, or linked to it) is read once, where it came first. The text is pi's own `project_context`, split by file: the first section a heading line, then its file
// tagged with its path, each later one its file tagged (`tag: false`: the files' own tags), globals first, nearest
// last, no size limit. The sections stay present: as many as the most files the worker has seen in one place
// (`AgentsLoads.count`), a place with fewer files rendering the first as a one-line "none" and the rest empty, so a
// move to a folder without AGENTS.md and back patches them instead of removing and re-adding them (Durable re-sends
// the whole prompt for a section that comes back out of order). No environment, only the server's file. A thing that
// goes away keeps its last switches here until the harness gives the part again without it (a reference keeps its last
// state, plugins.md §7).

import { type Context, withTicks } from "@earendil-works/p4/v1";
import type { ExecutionEnv, HeldThing, PromptSection } from "@earendil-works/p4/v1/worker";
import type { AgentsFilesKind, AgentsFilesSwitches } from "./contract.ts";
import type { AgentsLoads } from "./loads.ts";

/** An AGENTS.md files thing the agent holds. */
type Held = HeldThing<typeof AgentsFilesKind>;

/** A file or folder an environment watches (Durable's `WatchTarget`). */
export type WatchTarget = Parameters<ExecutionEnv["watch"]>[0][number];

/** One file the section shows: its full path as the folder it was found in names it, and its text. */
type AgentsFile = { readonly path: string; readonly text: string };

/** A folder to look in (its full path), and the environment that reads it. */
type Folder = { readonly fs: ExecutionEnv; readonly path: string };

/**
 * The sections of `nearest`, the nearest AGENTS.md files thing the agent holds (`undefined`: none held): `count` of
 * them, as `loads` keep the files of the request's conversation's location (by `nearest`'s switches now).
 */
export function projectContextSections(
	nearest: Held | undefined,
	loads: AgentsLoads,
	count: number,
): readonly PromptSection[] {
	return Array.from({ length: count }, (_, index) => ({
		key: `project_context_${index}`,
		tag: false,
		render: async ({ env, conversationId }, context) => {
			const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
			const files =
				read === undefined
					? NO_FILES
					: await loads.files(
							conversationId,
							env,
							{
								serverGlobal: read.serverGlobal.value,
								machineGlobal: read.machineGlobal.value,
								workingFolder: read.workingFolder.value,
							},
							context,
						);
			const file = files[index];
			if (index === 0) return file === undefined ? NONE : `${HEADING}\n\n${file}`;
			return file ?? "";
		},
	}));
}

/** No file. */
const NO_FILES: readonly string[] = [];

/** The first section's text where no file applies: one line, so the section stays (see the file's head). */
const NONE = "No AGENTS.md files apply here.";

/**
 * The files `switches` ask for, read now on the server's machine (`server`) and through `env`, each tagged with its
 * path as its section shows it, in order.
 */
export async function projectContextFiles(
	switches: AgentsFilesSwitches,
	server: ExecutionEnv,
	env: ExecutionEnv | undefined,
	context: Context,
): Promise<readonly string[]> {
	return (await agentsFiles(switches, server, env, context)).map(tagged);
}

/**
 * What to watch for the files a read could take on `fs` (`server`: the global ones only; else also every folder from
 * `/` down to the working folder): each folder's file under every one of `NAMES`, missing ones too (creating one is a
 * change).
 */
export async function watchTargets(
	fs: ExecutionEnv,
	working: boolean,
	context: Context,
): Promise<readonly WatchTarget[]> {
	const folders = [...(await resolved(fs, GLOBAL_FOLDER, context)), ...(working ? await walk(fs, context) : [])];
	const targets: WatchTarget[] = [];
	for (const { path: folder } of folders) {
		for (const name of NAMES) {
			const path = await fs.joinPath([folder, name], context);
			if (path.ok) targets.push({ path: path.value });
		}
	}
	return targets;
}

/** The global file's folder on the machine, before `~` is resolved. */
const GLOBAL_FOLDER = "~/.pi/p4";

/** The files `switches` ask for, read on the server's machine and through `env`, in order (see the file's head). */
async function agentsFiles(
	switches: AgentsFilesSwitches,
	server: ExecutionEnv,
	env: ExecutionEnv | undefined,
	context: Context,
): Promise<readonly AgentsFile[]> {
	const sources = await Promise.all([
		switches.serverGlobal ? resolved(server, GLOBAL_FOLDER, context) : [],
		// On This device the hands' global file is the server's: its own switch decides it alone.
		switches.machineGlobal && env !== undefined && env.id !== server.id ? resolved(env, GLOBAL_FOLDER, context) : [],
		switches.workingFolder && env !== undefined ? walk(env, context) : [],
	]);
	const folders = await distinct(sources.flat(), context);
	const found = await Promise.all(folders.map((folder) => fileIn(folder, context)));
	// A read that failed for the abort counted as no file: the section is not rendered from what was left.
	context.abortSignal?.throwIfAborted();
	return found.filter((file): file is AgentsFile => file !== undefined && file.text !== "");
}

/** `path` as a full path on `fs`'s machine (`~` its home), as a list: none when it doesn't resolve. */
async function resolved(fs: ExecutionEnv, path: string, context: Context): Promise<readonly Folder[]> {
	const absolute = await fs.absolutePath(path, context);
	return absolute.ok ? [{ fs, path: absolute.value }] : [];
}

/** The working folder of `env` and every folder above it, from the root down. */
async function walk(env: ExecutionEnv, context: Context): Promise<readonly Folder[]> {
	// `"."`, not `env.cwd`: a relative working folder resolved against itself would name another folder.
	const [cwd] = await resolved(env, ".", context);
	return cwd === undefined ? [] : (await fromRoot(env, cwd.path, context)).map((path) => ({ fs: env, path }));
}

/** `folder` and every folder above it, from the root down to `folder`, each a full path as the machine writes it. */
async function fromRoot(env: ExecutionEnv, folder: string, context: Context): Promise<readonly string[]> {
	const folders = [folder];
	for (;;) {
		const parent = await env.joinPath([folders[0]!, ".."], context);
		if (!parent.ok || parent.value === folders[0]) return folders;
		folders.unshift(parent.value);
	}
}

/**
 * `folders` that exist, each once: the first of those that are one folder on one machine (the same file namespace and
 * real path: the global folder reached again by the walk, or through a link), keeping its path as shown. A file linked
 * from another folder is not followed: its folders differ, so it can come twice.
 */
async function distinct(folders: readonly Folder[], context: Context): Promise<readonly Folder[]> {
	const real = await Promise.all(folders.map(({ fs, path }) => fs.canonicalPath(path, context)));
	const seen = new Map<string, Set<string>>();
	return folders.filter(({ fs }, i) => {
		const path = real[i]!;
		// A folder that doesn't resolve doesn't exist (or can't be reached): it holds no file to read.
		if (!path.ok) return false;
		const paths = seen.get(fs.id) ?? new Set<string>();
		if (paths.has(path.value)) return false;
		seen.set(fs.id, paths.add(path.value));
		return true;
	});
}

/** The names a folder's file may have, the first readable one taken: pi's, in pi's order. */
const NAMES = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];

/** `folder`'s file: the first of `NAMES` that reads as a text file, its byte-order mark dropped; none: `undefined`. */
async function fileIn({ fs, path: folder }: Folder, context: Context): Promise<AgentsFile | undefined> {
	for (const name of NAMES) {
		const path = await fs.joinPath([folder, name], context);
		if (!path.ok) continue;
		const read = await fs.readTextFile(path.value, context);
		if (!read.ok) continue;
		return { path: path.value, text: read.value.startsWith(BOM) ? read.value.slice(1) : read.value };
	}
	return undefined;
}

/** A byte-order mark: Node's UTF-8 decoding of a whole file keeps it. */
const BOM = "\uFEFF";

/** What the agent reads before the files. */
const HEADING = "Project-specific instructions and guidelines:";

/** `file` as the section shows it: tagged with its path, as pi does. */
function tagged({ path, text }: AgentsFile): string {
	return `<project_instructions path="${path}">\n${text}\n</project_instructions>`;
}
