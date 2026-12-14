// The `file` mention type (ERNDL-710, target §6 and §18 "Mentions"): a file or a folder on a machine, by its full path.
// Shared by the page side (`file-mention-web.tsx`: the `@` source over `Files.search`, the side pane as where a click
// goes) and the worker side (`file-expansion.ts`: what the model reads, through the conversation's tools'
// environment). A subject is addressable as it is: its machine one plain segment of the address, its path absolute
// with no `.`, `..` or empty names, so the pane's piece (`~side/pi.files.file/<machine>/<names…>`) is the subject's
// own, never one the address's normalization moves to another machine or folder (`file-open.ts`). Data only.

import { obj, PLACED_PATH_PATTERN, type Static, str } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { defineMentionType } from "@earendil-works/p4/v1/mentions";
import { filesPlugin } from "./plugin.ts";

/**
 * A file's or a folder's full path as its machine spells it (`PLACED_PATH_PATTERN`, `FolderPath`'s grammar and bound,
 * unbranded: a file's too): what a mention names and a completion's resolved link answers.
 */
export const PlacedFilePath = str({ min: 1, max: 4096, pattern: PLACED_PATH_PATTERN });

/**
 * What a file mention names: a machine (one plain segment: no `/`, `\`, `?`, `#`, `%`, never `.` or `..`) and a full
 * path on it as its system joins one (`full-paths.ts`: POSIX's `/…`, Windows' `C:\…` or `\\server\share\…` with `\`
 * alone between names; its names neither empty, `.` nor `..`), a file's or a folder's. Wire input and stored data: the
 * worker and the page check it before reading it.
 */
export const FileSubject = obj({
	machine: str<MachineId>({ min: 1, max: 200, pattern: "^(?!\\.\\.?$)[^/\\\\?#%\\s]+$" }),
	path: PlacedFilePath,
});

/** What a file mention names (see `FileSubject`). */
export type FileSubject = Static<typeof FileSubject>;

/** A file or a folder on a machine: the `@` completion of file names. */
export const FileMention = defineMentionType(filesPlugin.id("file"), FileSubject);
