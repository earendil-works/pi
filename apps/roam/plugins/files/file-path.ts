// A path an answer wrote, or a call acted on, as the file mention it names (target §18, "An answer's mentions"). Placed
// as the coding tools place it (`fullPath`: full, or in the conversation's working folder, else the machine's home;
// `~/…` and `~\…` in the home folder, `Files`' followed `home`) from its form alone (`place`: a folder's by a slash at
// its end), so a chip draws without asking the machine. Asked of the machine only when its chip is pressed (`check`:
// `Files.info`, as the reader: without Use there no `Files` is held): the subject the machine answered (its spelling;
// the label stays as written, a folder's with a slash at its end as a folder's mention is labelled, `folderLabel`: so
// it opens the Files pane, a file's the File pane). A path naming nothing there (not there, not a folder on its way:
// `namesNothing`) is tried in each folder its answer names near it (`folders`, nearest first: the agent named a folder
// once, then its files by name alone; the nearest one holding it wins), then searched for below where it was placed (`Files.search`, the composer's `@` search): the entries
// ending in it at a separator, so a bare `install.md` finds `docs/install.md`; one is what it names, several a choice,
// none a miss (a full path is not searched). Any other failure (the machine unreachable for a moment, Use gone, an I/O
// failure, a lost link) rejects, so a passing failure never reads as a miss. Each ask goes through the reader's
// `useAction` `overlap` (its latest). The transcript keeps what each path's chip shows (`path-mentions.ts`).

import { type Context, checkValue, isFullPath, pathParts, type Reference } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Action } from "@earendil-works/pi-roam/v1/web";
import type { PathCheck, PathReading } from "@earendil-works/pi-roam/v1/web/mentions";
import type { FileEntry, Files } from "./contract.ts";
import { FileSubject } from "./file-mention.ts";
import { filePath, folderLabel } from "./file-open.ts";
import { namesNothing } from "./file-source.ts";
import { fullPath } from "./spot.ts";

/**
 * The reading of written paths on `machine` (its home folder `home`) through `files`, relative ones in `folder` (none:
 * the home folder): `place` from a path's form, `check` through the caller's latest run (`runOf()`): a file's or a
 * folder's subject there with its chip's label, `undefined` for a path naming nothing the reader may open.
 */
export function filePathReading(
	files: Pick<Reference<typeof Files>, "info" | "search">,
	machine: MachineId,
	folder: string | undefined,
	home: string,
	runOf: () => Action["overlap"],
): PathReading<FileSubject> {
	return {
		place: (path) => {
			const full = placed(home, folder, path);
			if (full === undefined) return undefined;
			// A folder's slash at its end is its label's, not its path's (a root keeps its own).
			const subject = { machine, path: full.length > 1 ? full.replace(/(?<=[^\\/:])[\\/]+$/, "") : full };
			// Wire input: the answer's words, as the subject the mention type checks.
			if (checkValue(FileSubject, subject) !== undefined) return undefined;
			return { subject, label: FOLDER_WRITTEN.test(path) ? folderLabel : asWritten };
		},
		check: async (path, folders = []) => {
			const full = placed(home, folder, path);
			// Wire input: one no file mention can hold is never asked.
			if (full === undefined || checkValue(FileSubject, { machine, path: full }) !== undefined) return NOT_SEARCHED;
			const named = await runOf()(async (ctx) => {
				const entry = await infoOf(files, full, ctx);
				if (entry !== undefined) return foundOf(machine, entry);
				const near = await nearFolder(files, machine, home, folder, path, full, folders, ctx);
				if (near !== undefined) return near;
				const below = searchFolder(home, folder, path);
				if (below === undefined) return NOT_SEARCHED;
				return searched(files, machine, below.folder, below.relative, FOLDER_WRITTEN.test(path), ctx);
			});
			if (named.kind === "failed") throw new Error(named.error);
			return named.value;
		},
	};
}

/** A check that searched nothing: a full path, or one no mention can hold. */
const NOT_SEARCHED: PathCheck<FileSubject> = { kind: "none", searched: undefined, partial: false };

/** What `full` is on the machine, `undefined` where it names nothing (any other failure thrown). */
async function infoOf(files: Pick<Reference<typeof Files>, "info">, full: string, ctx: Context) {
	try {
		return await files.info({ path: full }, ctx);
	} catch (error) {
		if (namesNothing(error)) return undefined;
		throw error;
	}
}

/**
 * Relative `path` (placed at `full`, naming nothing there) in the nearest of `folders` holding it: each placed as a
 * written path is, all asked at once (a press waits for one round trip, not one per folder); `undefined` where none
 * does, for a full or `~/…` path (it names one place) and without folders.
 */
async function nearFolder(
	files: Pick<Reference<typeof Files>, "info">,
	machine: MachineId,
	home: string,
	folder: string | undefined,
	path: string,
	full: string,
	folders: readonly string[],
	ctx: Context,
): Promise<PathCheck<FileSubject> | undefined> {
	if (folders.length === 0 || isFullPath(path) || path.startsWith("~")) return undefined;
	const tried = new Set([full]);
	const candidates: string[] = [];
	for (const written of folders) {
		const base = placed(home, folder, written);
		const each = base === undefined ? undefined : fullPath(path, base);
		if (each === undefined || tried.has(each)) continue;
		tried.add(each);
		// Wire input: a folder from the answer's words no mention can hold is never asked.
		if (checkValue(FileSubject, { machine, path: each }) === undefined) candidates.push(each);
	}
	const entries = await Promise.all(candidates.map((each) => infoOf(files, each, ctx)));
	const entry = entries.find((each) => each !== undefined);
	return entry === undefined ? undefined : foundOf(machine, entry);
}

/** What the machine answered for a path as the subject it names; nothing for one no mention can carry. */
function foundOf(machine: MachineId, entry: FileEntry): PathCheck<FileSubject> {
	// The path the machine checked, as it spells it (`C:\Work\A.md` for a written `c:/work/a.md`): one file, one key.
	const answered = { machine, path: entry.path };
	// One no mention can carry (a short link's target past 4,096 characters) names nothing.
	if (checkValue(FileSubject, answered) !== undefined) return NOT_SEARCHED;
	return { kind: "found", subject: answered, label: entry.kind === "directory" ? folderLabel : asWritten };
}

/**
 * Where a written path naming nothing is searched for: below the folder it was placed in (the working folder, else
 * home; `~/…` below home), the path relative to it; none for a full path (it names exactly one place).
 */
function searchFolder(
	home: string,
	folder: string | undefined,
	path: string,
): { readonly folder: string; readonly relative: string } | undefined {
	if (path === "~" || path.startsWith("~/") || path.startsWith("~\\"))
		return { folder: home, relative: path.slice(2) };
	if (isFullPath(path) || path.startsWith("~")) return undefined;
	return { folder: folder ?? home, relative: path };
}

/** The most entries a press offers to choose from: the best by the search's score. */
const CHOICES_MAX = 20;

/**
 * The entries below `folder` ending in `relative` at a separator (a folder's alone where it was written as one), from
 * the machine's search for it: one is what it names, several a choice, none a miss.
 */
async function searched(
	files: Pick<Reference<typeof Files>, "search">,
	machine: MachineId,
	folder: string,
	relative: string,
	wantsFolder: boolean,
	ctx: Context,
): Promise<PathCheck<FileSubject>> {
	const { entries, partial } = await endingIn(files, folder, relative, wantsFolder ? "directory" : "any", ctx);
	const ending = entries
		.map((hit) => ({
			subject: { machine, path: hit.path },
			label: hit.kind === "directory" ? folderLabel : asWritten,
			shown: hit.shown,
		}))
		.filter((entry) => checkValue(FileSubject, entry.subject) === undefined);
	const [only, second] = ending;
	if (only !== undefined && second === undefined) return { kind: "found", subject: only.subject, label: only.label };
	if (only !== undefined) return { kind: "several", found: ending, partial };
	return { kind: "none", searched: folder, partial };
}

/** An entry a search found ending in a written path: its full path, its kind, and its path below where it looked. */
export type EndingEntry = {
	readonly path: string;
	readonly kind: "file" | "directory";
	readonly shown: string;
};

/**
 * The entries below `folder` whose paths end in `relative` at a separator (of `kind`, or either), best first, at most
 * `CHOICES_MAX`, from the machine's search for it (`Files.search`); `partial`: the search was cut short.
 */
export async function endingIn(
	files: Pick<Reference<typeof Files>, "search">,
	folder: string,
	relative: string,
	kind: "file" | "directory" | "any",
	ctx: Context,
): Promise<{ readonly entries: readonly EndingEntry[]; readonly partial: boolean }> {
	// Names compared by the machine's own rules (`pathParts`, below `folder`): `.` and doubled separators gone.
	const below = pathParts(folder)?.names.length ?? 0;
	const wanted = pathParts(folder, relative)?.names.slice(below) ?? [];
	if (wanted.length === 0) return { entries: [], partial: false };
	const found = await files.search({ folder, query: relative.replace(SEPARATORS_END, "").slice(0, 200) }, ctx);
	const entries = found.files
		.filter(
			(hit) =>
				(kind === "any" || hit.kind === kind) &&
				endsWithNames(pathParts(folder, hit.path)?.names.slice(below) ?? [], wanted),
		)
		.slice(0, CHOICES_MAX)
		.map((hit) => ({
			path: filePath(folder, hit.path),
			kind: hit.kind,
			shown: hit.kind === "directory" ? folderLabel(hit.path) : hit.path,
		}));
	return { entries, partial: found.partial };
}

/** Separators at a path's end: a folder's slash. */
const SEPARATORS_END = /[\\/]+$/;

/** Whether `names` ends with `tail`, name by name. */
function endsWithNames(names: readonly string[], tail: readonly string[]): boolean {
	if (tail.length === 0 || tail.length > names.length) return false;
	const from = names.length - tail.length;
	return tail.every((name, at) => names[from + at] === name);
}

/** A path written as a folder's: a separator at its end (the words an answer wrote, never a placed path). */
const FOLDER_WRITTEN = /[\\/]$/;

/** A file's chip: labelled by the words that wrote it. */
const asWritten = (written: string) => written;

/**
 * `path` full: `~` and `~/…` (`~\…` too) in the machine's home folder, else as the tools place it (in `folder`, else
 * home).
 */
function placed(home: string, folder: string | undefined, path: string): string | undefined {
	if (path === "~" || path.startsWith("~/") || path.startsWith("~\\")) return filePath(home, path.slice(2));
	if (path.startsWith("~")) return undefined;
	return fullPath(path, folder ?? (isFullPath(path) ? undefined : home));
}
