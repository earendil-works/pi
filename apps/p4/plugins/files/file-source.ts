// The `file` mention type's search on the page (ERNDL-710), apart from its components so it can be tested alone, one
// per place the source looks in (`FileScope`), each item keyed by what it names (`fileKey`: two places' finds show
// once). In the composer's own place a plain query searches below the working
// folder (`Files.search`), labelled relative to it; a path-shaped one completes one folder at a time
// (`Files.complete`), its items said relative in the working folder, else `~/…` only where the query starts `~/`, else
// in full (`stepLabel`): the folder's entries and "Mention this folder", first where the query ends in its `/` (the
// folder just entered: Enter mentions it, the arrows reach its entries), else last. In another place (a folder or a workspace
// a chip adds) a plain query searches below that place's folder, each item said so it means something outside it
// (`~/…` or full, never relative to the composer's folder), beside the place's name where it is another workspace, and
// a path-shaped query finds nothing there: a path is read in the composer's own place, one folder at a time, so `../`
// or `~/` never means two folders at once (on two machines). A folder's label ends in a slash (the chip spec), so its
// text (`@src/`) is what the person types to name it; a folder picked in the composer's own place, from either, goes
// on inside it (`continueWith`), unless its name holds what ends the `@` trigger's match (a space, `,;:!?"`), which the
// person can't go on typing in: that folder is mentioned as it is, as one found in another place always is (going on
// would read the path in the composer's own place). The folder a step is in is mentioned by its row, or by a space
// typed after its text (the composer turns a text naming an item into its chip: a step's items are named by the text
// typed, `typed`, also where they are said otherwise). The machine's home folder is asked for only by a query that
// needs it (a path, a search with no working folder, another place's labels), within that search's own lifetime, and
// kept only once found: a failed lookup is asked again by the next search. A folder the machine says isn't there or
// isn't one is nothing found; any other failure (the machine unreachable, Use gone) fails the search, so the list
// says why.

import type { Context, Reference } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { DescriptionIcon, FolderIcon, messageOf } from "@earendil-works/p4/v1/web";
import type { SourceItem } from "@earendil-works/p4/v1/web/mentions";
import type { Files, FilesCompleted, FilesFound } from "./contract.ts";
import type { FileSubject } from "./file-mention.ts";
import { fileKey, filePath, isPathQuery, pathLabel, pathStep, stepLabel } from "./file-open.ts";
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

/** What the search answers for a query: its items. */
export type FileSearch = (query: string, context: Context) => Promise<readonly SourceItem<FileSubject>[]>;

/**
 * Which scope a search looks in, as its items are said: the composer's own place (`base`: below the working folder
 * `working`, none: home; labels relative there; paths completed), or another place (`other`: below `folder`, none:
 * home; labels `~/…` or full, `hint` beside them where it is another workspace; paths find nothing).
 */
export type FileScope =
	| { readonly kind: "base"; readonly working: string | undefined }
	| { readonly kind: "other"; readonly folder: string | undefined; readonly hint: string | undefined };

/**
 * The search of the `file` source on `machine` through `files` in `scope`, home asked of `home`, "Mention this folder"
 * worded `mentionFolder`.
 */
export function fileSearch(
	files: Pick<Reference<typeof Files>, "search" | "complete">,
	machine: MachineId,
	scope: FileScope,
	home: HomeLookup,
	mentionFolder: string,
): FileSearch {
	return async (query, context) => {
		if (scope.kind === "other")
			return isPathQuery(query) ? [] : searchedElsewhere(files, machine, scope, home, query, context);
		const { working } = scope;
		if (isPathQuery(query))
			return completed(files, machine, query, working, await home.get(context), mentionFolder, context);
		const under = working ?? (await home.get(context));
		const found = await files.search({ folder: under, query }, context);
		return found.files.map((entry, index) => {
			const { path } = entry;
			const folder = entry.kind === "directory";
			return {
				...searchItem(machine, under, entry, found.files.length - index),
				label: folder ? folderLabel(path) : path,
				...(folder && !ENDS_MATCH.test(path) ? { continueWith: folderLabel(path) } : {}),
			};
		});
	};
}

/** A plain query's items in another place (`scope`): said `~/…` or full, its place's name beside them. */
async function searchedElsewhere(
	files: Pick<Reference<typeof Files>, "search">,
	machine: MachineId,
	scope: Extract<FileScope, { kind: "other" }>,
	home: HomeLookup,
	query: string,
	context: Context,
): Promise<readonly SourceItem<FileSubject>[]> {
	const under = scope.folder ?? (await home.get(context));
	// Home is needed for the labels either way: asked beside the search, never after it.
	const [found, homeFolder] = await Promise.all([files.search({ folder: under, query }, context), home.get(context)]);
	return found.files.map((entry, index) => {
		const item = searchItem(machine, under, entry, found.files.length - index);
		const said = pathLabel(item.subject.path, undefined, homeFolder);
		return {
			...item,
			label: entry.kind === "directory" ? folderLabel(said) : said,
			...(scope.hint === undefined ? {} : { hint: scope.hint }),
		};
	});
}

/** A search's entry (its path relative to `under`) as an item scored `score`, but for how it is said. */
function searchItem(
	machine: MachineId,
	under: string,
	{ path, kind }: FilesFound["files"][number],
	score: number,
): Omit<SourceItem<FileSubject>, "label"> {
	const subject = { machine, path: filePath(under, path) };
	return {
		key: fileKey(subject),
		subject,
		Icon: kind === "directory" ? FolderIcon : DescriptionIcon,
		// The server's order (dotted paths last, then by rank) kept: a group orders by score.
		score,
	};
}

/** What ends the `@` trigger's match in the composer: a folder named with one can't be gone into by typing on. */
const ENDS_MATCH = /[\s,;:!?"]/;

/** `typed`, the text naming an entry as the person types it, where it is not its `label` (`SourceItem.typed`). */
function typedAs(typed: string, label: string): { readonly typed?: string } {
	return typed === label ? {} : { typed };
}

/** A folder's label: its path's, ending in a slash (the root's is one already). */
function folderLabel(label: string): string {
	return label.endsWith("/") ? label : `${label}/`;
}

/** The files plugin's messages' namespace: its refusals carry one of them. */
const FILES_MESSAGES = messages.message("notFound").namespace;

/** The refusals that mean "nothing to complete here": none there, not a folder. */
const EMPTIES: ReadonlySet<string> = new Set(["notFound", "notFolder"]);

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
	const start = working ?? homeFolder;
	const step = pathStep(query, homeFolder, start);
	let found: FilesCompleted;
	try {
		found = await files.complete({ folder: step.folder, prefix: step.prefix }, context);
	} catch (error) {
		const message = messageOf(error);
		if (message?.namespace === FILES_MESSAGES && EMPTIES.has(message.key)) return [];
		throw error;
	}
	const items: SourceItem<FileSubject>[] = found.entries.map(({ name, kind }, index) => {
		const path = filePath(step.folder, name);
		const folder = kind === "directory";
		const said = stepLabel(path, step.typed, start, homeFolder);
		const label = folder ? folderLabel(said) : said;
		return {
			key: fileKey({ machine, path }),
			subject: { machine, path },
			label,
			...typedAs(`${step.typed}${name}${folder ? "/" : ""}`, label),
			Icon: folder ? FolderIcon : DescriptionIcon,
			// The server's order (dotted names last, then by rank, folders first among equals) kept: a group orders by
			// score.
			score: found.entries.length - index,
			...(folder && !ENDS_MATCH.test(name) ? { continueWith: `${step.typed}${name}/` } : {}),
		};
	});
	// First in a folder just entered (nothing typed after its `/`), so Enter mentions it; else last, below the entries
	// the typed start names.
	const label = folderLabel(stepLabel(step.folder, step.typed, start, homeFolder));
	items.push({
		key: fileKey({ machine, path: step.folder }),
		subject: { machine, path: step.folder },
		label,
		...typedAs(step.typed, label),
		hint: mentionFolder,
		Icon: FolderIcon,
		score: step.prefix === "" ? found.entries.length + 1 : 0,
	});
	return items;
}
