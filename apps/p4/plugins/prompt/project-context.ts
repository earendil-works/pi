// The AGENTS.md files kind's prompt sections: a heading section (`project_context`), then one section per `AGENTS.md`
// file keyed by the file's path, on another machine than the server's prefixed with that machine's name
// (`gpu:/home/ann/AGENTS.md`; `tag: false`: the text is the file tagged with its path), as the worker's loads keep
// them per location (`loads.ts`: watched, read once and again after a change), so an edited or a new file sends only
// its own section, and the update the model reads names the file. The nearest AGENTS.md files thing the agent holds
// decides which files, by its switches, in this order: the server's global file (`serverGlobal`: the file of `~/.pi/p4`
// on the machine the server and this worker run on, read here directly); the hands' global file (`machineGlobal`: the
// same folder's through the request's environment, `~` that machine's home, resolved by the environment), only when
// the hands are another machine (their files another namespace than the server's): on This device it is the server's
// file, which `serverGlobal` alone decides; then from `/` down to the working folder (`workingFolder`), each folder's
// file, through the request's environment. A folder's file is the first of pi's names that reads: `AGENTS.override.md`,
// `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` (`NAMES`). A name that can't be read as a text file (missing, a
// folder, unreadable) gives way to the next; a file whose text is empty gives its folder nothing; a byte-order mark is
// dropped; a folder reached twice on one machine (the same real path: the working folder at or below `~/.pi/p4`, or
// linked to it) is read once, where it came first. The text is pi's own `project_context`, split by file: the heading
// line, then each file tagged with its path, globals first, nearest last, no size limit; each file kept with its key,
// its path, its tagged text and the switch it comes by (`ContextFile`), for the prompt context. The part has a section
// for every file the loads know in any location (`AgentsLoads.keys`); a conversation's request renders those of its own
// files and leaves the others out. With none of its own, the heading is left out too, so nothing about AGENTS.md is
// sent, as pi does. No environment, only
// the server's file. A thing that goes away keeps its last switches here until the harness gives the part again
// without it (a reference keeps its last state, plugins.md §7).

import { type Context, withTicks } from "@earendil-works/p4/v1";
import type { ExecutionEnv, HeldThing, PromptSection } from "@earendil-works/p4/v1/worker";
import type { AgentsFilesKind, AgentsFilesSwitches } from "./contract.ts";
import type { AgentsLoads } from "./loads.ts";

/** An AGENTS.md files thing the agent holds. */
type Held = HeldThing<typeof AgentsFilesKind>;

/** A file or folder an environment watches (Durable's `WatchTarget`). */
export type WatchTarget = Parameters<ExecutionEnv["watch"]>[0][number];

/** What a section's render gets (Durable's `PromptInput`). */
type PromptInput = Parameters<PromptSection["render"]>[0];

/** The switch a file comes by. */
export type AgentsFileSource = keyof AgentsFilesSwitches;

/** One file the section shows: its full path as the folder it was found in names it, its text and its switch. */
type AgentsFile = {
	readonly path: string;
	readonly text: string;
	readonly source: AgentsFileSource;
	/** The environment it was read through: which machine it is on. */
	readonly fs: ExecutionEnv;
};

/**
 * One file as the prompt gets it: its section's key (its path; see `projectContextFiles`), its full path, its text
 * tagged with that path (its section's text), and the switch it comes by (what the prompt context shows it under).
 */
export type ContextFile = {
	readonly key: string;
	readonly path: string;
	readonly tagged: string;
	readonly source: AgentsFileSource;
};

/** A folder to look in (its full path), and the environment that reads it. */
type Folder = { readonly fs: ExecutionEnv; readonly path: string };

/** A folder to look in, and the switch that asks for it. */
type SourcedFolder = Folder & { readonly source: AgentsFileSource };

/**
 * The sections of `nearest`, the nearest AGENTS.md files thing the agent holds (`undefined`: none held): the heading,
 * then one per key of `keys` (the files' keys the loads know, in prompt order), each rendering its file where the
 * request's conversation gets it (as `loads` keep the files of its location, by `nearest`'s switches now).
 */
export function projectContextSections(
	nearest: Held | undefined,
	loads: AgentsLoads,
	keys: readonly string[],
): readonly PromptSection[] {
	const files = async ({ env, conversationId }: PromptInput, context: Context): Promise<readonly ContextFile[]> => {
		const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
		if (read === undefined) return NO_FILES;
		const switches = {
			serverGlobal: read.serverGlobal.value,
			machineGlobal: read.machineGlobal.value,
			workingFolder: read.workingFolder.value,
		};
		return loads.files(conversationId, env, switches, context);
	};
	return [
		{
			key: HEADING_KEY,
			tag: false,
			render: async (input, context) => ((await files(input, context)).length === 0 ? undefined : HEADING),
		},
		...keys.map(
			(key): PromptSection => ({
				key,
				tag: false,
				render: async (input, context) => (await files(input, context)).find((file) => file.key === key)?.tagged,
			}),
		),
	];
}

/** The heading section's key: pi's name for the files' prompt part. */
const HEADING_KEY = "project_context";

/** No file. */
const NO_FILES: readonly ContextFile[] = [];

/** What the agent reads before the files. */
const HEADING = "Project-specific instructions and guidelines:";

/**
 * The files `switches` ask for, read now on the server's machine (`server`) and through `env` (on the machine named
 * `machine`), each with its key, its path and its text tagged as its section shows it, in order. A file's key is its
 * path on the server's machine, else `<machine>:<path>`: two machines may have a file at one path (the same home path
 * on both), and each needs a section of its own. A machine whose name is unknown (a request whose location is not
 * known) is named by its environment's id.
 */
export async function projectContextFiles(
	switches: AgentsFilesSwitches,
	server: ExecutionEnv,
	env: ExecutionEnv | undefined,
	context: Context,
	machine?: string,
): Promise<readonly ContextFile[]> {
	return (await agentsFiles(switches, server, env, context)).map((file) => ({
		key: file.fs.id === server.id ? file.path : `${machine ?? file.fs.id}:${file.path}`,
		path: file.path,
		tagged: tagged(file),
		source: file.source,
	}));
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
	const [serverGlobal, machineGlobal, workingFolder] = await Promise.all([
		switches.serverGlobal ? resolved(server, GLOBAL_FOLDER, context) : [],
		// On This device the hands' global file is the server's: its own switch decides it alone.
		switches.machineGlobal && env !== undefined && env.id !== server.id ? resolved(env, GLOBAL_FOLDER, context) : [],
		switches.workingFolder && env !== undefined ? walk(env, context) : [],
	]);
	const sourced = (source: AgentsFileSource, folders: readonly Folder[]) =>
		folders.map((folder): SourcedFolder => ({ ...folder, source }));
	const folders = await distinct(
		[
			...sourced("serverGlobal", serverGlobal),
			...sourced("machineGlobal", machineGlobal),
			...sourced("workingFolder", workingFolder),
		],
		context,
	);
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
async function distinct<F extends Folder>(folders: readonly F[], context: Context): Promise<readonly F[]> {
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
async function fileIn({ fs, path: folder, source }: SourcedFolder, context: Context): Promise<AgentsFile | undefined> {
	for (const name of NAMES) {
		const path = await fs.joinPath([folder, name], context);
		if (!path.ok) continue;
		const read = await fs.readTextFile(path.value, context);
		if (!read.ok) continue;
		return { path: path.value, text: read.value.startsWith(BOM) ? read.value.slice(1) : read.value, source, fs };
	}
	return undefined;
}

/** A byte-order mark: Node's UTF-8 decoding of a whole file keeps it. */
const BOM = "\uFEFF";

/** `file` as the section shows it: tagged with its path, as pi does. */
function tagged({ path, text }: AgentsFile): string {
	return `<project_instructions path="${path}">\n${text}\n</project_instructions>`;
}
