// The line a file was opened at (`FileLinks`), per file on this page: the File pane marks it in its viewer and brings
// it into sight once, the mark staying. Page state, never the address: the File pane's tab is the file's whatever its
// line (another line is no other tab), so a reload shows the file from its start.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** A line asked for a file: its number (1-based), and whether it is still to be brought into sight. */
export type AskedLine = { readonly line: number; readonly reveal: boolean };

/** The line asked for each file, by its machine and path (`fileKey`). */
export const AskedLines = plugin("pi.files").pageSlot<AskedLine | undefined>("asked-line", { initial: undefined });
