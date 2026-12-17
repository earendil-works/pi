// A path an answer wrote, or a call acted on, as the file mention it names (target §18, "An answer's mentions"). Placed
// as the coding tools place it (`fullPath`: full, or in the conversation's working folder, else the machine's home;
// `~/…` and `~\…` in the home folder, `Files`' followed `home`) from its form alone (`place`: a folder's by a slash at
// its end), so a chip draws without asking the machine. Asked of the machine only when its chip is pressed (`check`:
// `Files.info`, as the reader: without Use there no `Files` is held): the subject the machine answered (its spelling;
// the label stays as written, a folder's with a slash at its end as a folder's mention is labelled, `folderLabel`: so
// it opens the Files pane, a file's the File pane). The machine's answer that it names nothing (not there, not a folder
// on its way: `namesNothing`) is a miss; any other failure (the machine unreachable for a moment, Use gone, an I/O
// failure, a lost link) rejects, so a passing failure never marks a path as naming nothing. Each ask goes through the
// reader's `useAction` `overlap` (its latest). The transcript keeps what each path's chip shows (`path-mentions.ts`).

import { checkValue, isFullPath, type Reference } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Action } from "@earendil-works/p4/v1/web";
import type { PathReading } from "@earendil-works/p4/v1/web/mentions";
import type { Files } from "./contract.ts";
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
	files: Pick<Reference<typeof Files>, "info">,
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
		check: async (path) => {
			const full = placed(home, folder, path);
			// Wire input: one no file mention can hold is never asked.
			if (full === undefined || checkValue(FileSubject, { machine, path: full }) !== undefined) return undefined;
			const named = await runOf()(async (ctx) => {
				try {
					// The path the machine checked, as it spells it (`C:\Work\A.md` for a written `c:/work/a.md`): one file,
					// one key.
					const { path: checked, kind } = await files.info({ path: full }, ctx);
					const answered = { machine, path: checked };
					// One no mention can carry (a short link's target past 4,096 characters) names nothing.
					if (checkValue(FileSubject, answered) !== undefined) return undefined;
					return { subject: answered, label: kind === "directory" ? folderLabel : asWritten };
				} catch (error) {
					if (namesNothing(error)) return undefined;
					throw error;
				}
			});
			if (named.kind === "failed") throw new Error(named.error);
			return named.value;
		},
	};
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
