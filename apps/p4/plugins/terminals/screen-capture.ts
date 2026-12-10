// A headless terminal's screen as the agents read it (`capture`, and a read while a full-screen program shows): plain
// text, the rows of the screen with up to some lines of scrollback before them, trailing blank lines left out.

import type { Cell, VtTerminal } from "./ghostty.ts";
import { plainText } from "./plain-text.ts";

/** Lines of scrollback a capture answers at most. */
export const MAX_CAPTURE_SCROLLBACK = 5000;

/** `vt`'s screen as plain text, with up to `scrollback` lines (at most `MAX_CAPTURE_SCROLLBACK`) before it. */
export function captureScreen(vt: VtTerminal, scrollback: number): string {
	const { total, length } = vt.scrollbar();
	const first = Math.max(0, total - length - Math.min(scrollback, MAX_CAPTURE_SCROLLBACK));
	const lines: string[] = [];
	// The viewport shows `length` rows at a time: page from `first` to the bottom, then scroll back down.
	vt.scroll("bottom");
	vt.scroll(first - (total - length));
	let next = first;
	for (;;) {
		const shown = vt.scrollbar();
		const rows = vt.frame(true).changed.map((row) => plainRow(row.cells));
		lines.push(...rows.slice(next - shown.offset));
		next = shown.offset + rows.length;
		if (shown.offset + shown.length >= shown.total) break;
		vt.scroll(shown.length);
	}
	vt.scroll("bottom");
	while (lines.length > 0 && plainText(lines.at(-1) ?? "") === "") lines.pop();
	return lines.join("\n");
}

/** A row's text: the second column of a wide character left out, trailing spaces trimmed. */
function plainRow(cells: readonly Cell[]): string {
	return cells
		.filter((cell) => cell.width !== 0)
		.map((cell) => cell.text || " ")
		.join("")
		.replace(/\s+$/, "");
}
