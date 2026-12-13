// The `file` mention type (ERNDL-710, target §6 and §18 "Mentions"): a file or a folder on a machine, by its full path.
// Shared by the page side (`file-mention-web.tsx`: the `@` source over `Files.search`, the side pane as where a click
// goes) and the worker side (`file-expansion.ts`: what the model reads, through the conversation's tools'
// environment). A subject is addressable as it is: its machine one plain segment of the address, its path absolute
// with no `.`, `..` or empty names, so the pane's piece (`~side/pi.files.file/<machine>/<names…>`) is the subject's
// own, never one the address's normalization moves to another machine or folder (`file-open.ts`). Data only.

import { obj, type Static, str } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { defineMentionType } from "@earendil-works/p4/v1/mentions";
import { filesPlugin } from "./plugin.ts";

/** A POSIX path as a subject names it: `/`, or each name after a `/`. */
const POSIX_SUBJECT = "^(?:/|(?:/(?!\\.\\.?(?:/|$))[^/\\x00]+)+)$";

/** A Windows path as a subject names it: a drive's or a share's root ending in `\`, then names split by `\`. */
const WINDOWS_SUBJECT =
	"^(?:[A-Za-z]:|\\\\\\\\[^\\\\/\\x00]+\\\\[^\\\\/\\x00]+)\\\\(?:(?!\\.\\.?(?:\\\\|$))[^\\\\/\\x00]+(?:\\\\(?!\\.\\.?(?:\\\\|$))[^\\\\/\\x00]+)*)?$";

/**
 * What a file mention names: a machine (one plain segment: no `/`, `\`, `?`, `#`, `%`, never `.` or `..`) and a full
 * path on it as its system joins one (`full-paths.ts`: POSIX's `/…`, Windows' `C:\…` or `\\server\share\…` with `\`
 * alone between names; its names neither empty, `.` nor `..`), a file's or a folder's. Wire input and stored data: the
 * worker and the page check it before reading it.
 */
export const FileSubject = obj({
	machine: str<MachineId>({ min: 1, max: 200, pattern: "^(?!\\.\\.?$)[^/\\\\?#%\\s]+$" }),
	path: str({ min: 1, max: 4096, pattern: `${POSIX_SUBJECT}|${WINDOWS_SUBJECT}` }),
});

/** What a file mention names (see `FileSubject`). */
export type FileSubject = Static<typeof FileSubject>;

/** A file or a folder on a machine: the `@` completion of file names. */
export const FileMention = defineMentionType(filesPlugin.id("file"), FileSubject);
