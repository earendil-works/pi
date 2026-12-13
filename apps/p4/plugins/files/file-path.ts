// A path an answer wrote as the file mention it names (target §18, "An answer's mentions"): placed as the coding tools
// place it (`fullPath`: full, or in the conversation's working folder, else the machine's home; `~/…` in the home
// folder), then asked of the machine (`Files.info`, as the reader: without Use there no `Files` is held), so a path
// becomes a mention only once it names a file or a folder the reader may open. A refusal (`invalid`: not found, hidden,
// unreadable) names nothing; any other failure (a lost link, the home folder not answered) rejects, so the transcript
// asks again later. The transcript keeps the answers per path (`path-mentions.ts`).

import { BACKGROUND_CONTEXT, checkValue, isChordError, isFullPath, type Reference } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { PathRead } from "@earendil-works/p4/v1/web/mentions";
import type { Files } from "./contract.ts";
import { FileSubject } from "./file-mention.ts";
import { filePath } from "./file-open.ts";
import { type HomeLookup, homeLookup } from "./file-source.ts";
import { fullPath } from "./spot.ts";

/**
 * The read of written paths on `machine` through `files`, relative ones in `folder` (none: the machine's home folder):
 * a file's or a folder's subject there, `undefined` for a path naming nothing the reader may open.
 */
export function filePathRead(
	files: Pick<Reference<typeof Files>, "home" | "info">,
	machine: MachineId,
	folder: string | undefined,
): PathRead<FileSubject> {
	const home = homeLookup(files);
	return async (path) => {
		const full = await placed(home, folder, path);
		if (full === undefined) return undefined;
		const subject = { machine, path: full };
		// Wire input: the answer's words, as the subject the mention type checks.
		if (checkValue(FileSubject, subject) !== undefined) return undefined;
		try {
			await files.info({ path: full }, BACKGROUND_CONTEXT);
			return subject;
		} catch (error) {
			if (isChordError(error, "invalid")) return undefined;
			throw error;
		}
	};
}

/**
 * `path` full: `~` and `~/…` (`~\…` too) in the machine's home folder, else as the tools place it (in `folder`, else
 * home).
 */
async function placed(home: HomeLookup, folder: string | undefined, path: string): Promise<string | undefined> {
	if (path === "~" || path.startsWith("~/") || path.startsWith("~\\"))
		return filePath(await home.get(BACKGROUND_CONTEXT), path.slice(2));
	if (path.startsWith("~")) return undefined;
	return fullPath(path, folder ?? (isFullPath(path) ? undefined : await home.get(BACKGROUND_CONTEXT)));
}
