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
// typed, `typed`, also where they are said otherwise). The machine's home folder is the source's (`Files`' followed
// `home`: a path, a search with no working folder and another place's labels need it). Each found item keeps the
// server's score (one scale for every place and both of the server's searches, so an exact match in one place ranks
// above loose ones in another). A folder the machine says isn't there or isn't one is nothing found; any other failure
// (the machine unreachable, Use gone) fails the search, so the list says why.

import type { Context, Reference } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { DescriptionIcon, FolderIcon, messageOf } from "@earendil-works/p4/v1/web";
import type { SourceItem } from "@earendil-works/p4/v1/web/mentions";
import type { Files, FilesCompleted, FilesFound } from "./contract.ts";
import type { FileSubject } from "./file-mention.ts";
import { fileKey, filePath, isPathQuery, pathLabel, pathStep, stepLabel } from "./file-open.ts";
import { messages } from "./messages.ts";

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
 * The search of the `file` source on `machine` (its home folder `home`) through `files` in `scope`, "Mention this
 * folder" worded `mentionFolder`.
 */
export function fileSearch(
	files: Pick<Reference<typeof Files>, "search" | "complete">,
	machine: MachineId,
	scope: FileScope,
	home: string,
	mentionFolder: string,
): FileSearch {
	return async (query, context) => {
		if (scope.kind === "other")
			return isPathQuery(query) ? [] : searchedElsewhere(files, machine, scope, home, query, context);
		const { working } = scope;
		if (isPathQuery(query)) return completed(files, machine, query, working, home, mentionFolder, context);
		const under = working ?? home;
		const found = await files.search({ folder: under, query }, context);
		return found.files.map((entry) => {
			const { path } = entry;
			const folder = entry.kind === "directory";
			return {
				...searchItem(machine, under, entry),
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
	home: string,
	query: string,
	context: Context,
): Promise<readonly SourceItem<FileSubject>[]> {
	const under = scope.folder ?? home;
	const found = await files.search({ folder: under, query }, context);
	return found.files.map((entry) => {
		const item = searchItem(machine, under, entry);
		const said = pathLabel(item.subject.path, undefined, home);
		return {
			...item,
			label: entry.kind === "directory" ? folderLabel(said) : said,
			...(scope.hint === undefined ? {} : { hint: scope.hint }),
		};
	});
}

/** A search's entry (its path relative to `under`) as an item, but for how it is said. */
function searchItem(
	machine: MachineId,
	under: string,
	{ path, kind, score }: FilesFound["files"][number],
): Omit<SourceItem<FileSubject>, "label"> {
	const subject = { machine, path: filePath(under, path) };
	return {
		key: fileKey(subject),
		subject,
		icon: kind === "directory" ? FolderIcon : DescriptionIcon,
		// The server's score: one scale for every place (its order, dotted paths last, never contradicted by it).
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

/** The refusals that mean the machine says a path names nothing: none there, or a component of it no folder. */
const ABSENT: ReadonlySet<string> = new Set(["notFound", "notFolder"]);

/**
 * Whether `error` is the machine's answer that a path names nothing (not there, not a folder on its way), not a failure
 * to ask (the machine unreachable, Use gone, an I/O failure), which may answer otherwise later.
 */
export function namesNothing(error: unknown): boolean {
	const message = messageOf(error);
	return message?.namespace === FILES_MESSAGES && ABSENT.has(message.key);
}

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
		// None there, not a folder: nothing to complete here.
		if (namesNothing(error)) return [];
		throw error;
	}
	// The folder as the machine spells it (`complete` placed it), never as typed: the chips' paths and keys are its.
	const items: SourceItem<FileSubject>[] = found.entries.map(({ name, kind, placed }, index) => {
		const listed = filePath(found.folder, name);
		// A link's subject is what it leads to, as placed: one file, one key, through a link or not.
		const path = placed ?? listed;
		const folder = kind === "directory";
		const said = stepLabel(listed, step.typed, start, homeFolder);
		const label = folder ? folderLabel(said) : said;
		return {
			key: fileKey({ machine, path }),
			subject: { machine, path },
			label,
			...typedAs(`${step.typed}${name}${folder ? "/" : ""}`, label),
			icon: folder ? FolderIcon : DescriptionIcon,
			// The server's order (dotted names last, then by rank, folders first among equals) kept: a group orders by
			// score.
			score: found.entries.length - index,
			...(folder && !ENDS_MATCH.test(name) ? { continueWith: `${step.typed}${name}/` } : {}),
		};
	});
	// First in a folder just entered (nothing typed after its `/`), so Enter mentions it; else last, below the entries
	// the typed start names. Typed as the query is, when it names the folder itself: a share's root typed without its
	// last separator (`\\server\share`) becomes a chip at Space or Send, not only once its `\` is typed.
	const label = folderLabel(stepLabel(found.folder, step.typed, start, homeFolder));
	items.push({
		key: fileKey({ machine, path: found.folder }),
		subject: { machine, path: found.folder },
		label,
		...typedAs(step.prefix === "" ? query : step.typed, label),
		hint: mentionFolder,
		icon: FolderIcon,
		score: step.prefix === "" ? found.entries.length + 1 : 0,
	});
	return items;
}
