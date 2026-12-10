// The `file` mention type's search on the page (ERNDL-710), apart from its components so it can be tested alone: a
// plain query searches below the working folder (`Files.search`); a path-shaped one completes one folder at a time
// (`Files.complete`): "Mention this folder" first, then the folder's entries, a folder going on inside it
// (`continueWith`) unless its name holds what ends the `@` trigger's match (a space, `,;:!?"`), which the person can't
// go on typing in: that folder is mentioned as it is. The machine's home folder is asked for only by a query that
// needs it (a path), within that search's own lifetime, and kept only once found: a failed lookup is asked again by the
// next search. A folder the machine says isn't there, isn't one or is hidden is nothing found; any other failure (the
// machine unreachable, Use gone) fails the search, so the list says why.

import type { Context, MachineId, Reference } from "@earendil-works/p4/v1";
import { DescriptionIcon, FolderIcon, messageOf, type SourceItem } from "@earendil-works/p4/v1/web";
import type { Files, FilesCompleted } from "./contract.ts";
import type { FileSubject } from "./file-mention.ts";
import { filePath, isPathQuery, pathLabel, pathStep } from "./file-open.ts";
import { messages } from "./messages.ts";

/** The machine's home folder for one source's searches: asked for at the first need, kept once found. */
export type HomeLookup = { readonly get: (context: Context) => Promise<string> };

/** `files`' home lookup (see `HomeLookup`): a failed ask keeps nothing, so the next one asks again. */
export function homeLookup(files: Pick<Reference<typeof Files>, "home">): HomeLookup {
	let found: string | undefined;
	return {
		get: async (context) => {
			found ??= await files.home({}, context);
			return found;
		},
	};
}

/** What the search answers for a query: its items, and whether it is a path's step (shown longer). */
export type FileSearch = (query: string, context: Context) => Promise<readonly SourceItem<FileSubject>[]>;

/**
 * The search of the `file` source on `machine` through `files`, the working folder `working` (none: home), home asked
 * of `home`, "Mention this folder" worded `mentionFolder`.
 */
export function fileSearch(
	files: Pick<Reference<typeof Files>, "search" | "complete">,
	machine: MachineId,
	working: string | undefined,
	home: HomeLookup,
	mentionFolder: string,
): FileSearch {
	return async (query, context) => {
		if (isPathQuery(query))
			return completed(files, machine, query, working, await home.get(context), mentionFolder, context);
		const under = working ?? (await home.get(context));
		const found = await files.search({ folder: under, query }, context);
		return found.files.map(({ path, kind }, index) => ({
			key: path,
			subject: { machine, path: filePath(under, path) },
			label: path,
			Icon: kind === "directory" ? FolderIcon : DescriptionIcon,
			// The server's order (dotted paths last, then by rank) kept: a group orders by score.
			score: found.files.length - index,
		}));
	};
}

/** What ends the `@` trigger's match in the composer: a folder named with one can't be gone into by typing on. */
const ENDS_MATCH = /[\s,;:!?"]/;

/** The files plugin's messages' namespace: its refusals carry one of them. */
const FILES_MESSAGES = messages.message("notFound").namespace;

/** The refusals that mean "nothing to complete here": none there, not a folder, hidden. */
const EMPTIES: ReadonlySet<string> = new Set(["notFound", "notFolder", "hidden"]);

/** The score of "Mention this folder": above every entry of the step, so it comes first. */
const THIS_FOLDER = 1_000;

/** One step of the path completion of `query` (see the file's head). */
async function completed(
	files: Pick<Reference<typeof Files>, "complete">,
	machine: MachineId,
	query: string,
	working: string | undefined,
	homeFolder: string,
	mentionFolder: string,
	context: Context,
): Promise<readonly SourceItem<FileSubject>[]> {
	const step = pathStep(query, homeFolder, working ?? homeFolder);
	let found: FilesCompleted;
	try {
		found = await files.complete({ folder: step.folder, prefix: step.prefix }, context);
	} catch (error) {
		const message = messageOf(error);
		if (message?.namespace === FILES_MESSAGES && EMPTIES.has(message.key)) return [];
		throw error;
	}
	const items: SourceItem<FileSubject>[] = [
		{
			key: "",
			subject: { machine, path: step.folder },
			label: pathLabel(step.folder, working, homeFolder),
			hint: mentionFolder,
			Icon: FolderIcon,
			score: THIS_FOLDER,
		},
	];
	for (const [index, { name, kind }] of found.entries.entries()) {
		const path = filePath(step.folder, name);
		const goesOn = kind === "directory" && !ENDS_MATCH.test(name);
		items.push({
			key: name,
			subject: { machine, path },
			label: pathLabel(path, working, homeFolder),
			Icon: kind === "directory" ? FolderIcon : DescriptionIcon,
			// The server's order (dotted names last, then folders first, then by rank) kept: a group orders by score.
			score: THIS_FOLDER - 1 - index,
			...(goesOn ? { continueWith: `${step.typed}${name}/` } : {}),
		});
	}
	return items;
}
