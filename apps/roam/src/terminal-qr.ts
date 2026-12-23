// A text as a QR code in a terminal, for a phone to scan (`pi-roam login`): two modules a character, one above the
// other in a half block, in black on white from the 256-color palette's fixed part, as a theme remaps the first 16 and
// scanners read a dark code on a light ground.

import { qrCode } from "./api/v1/shared/qr-code.ts";

/** The light modules a scanner needs around a code. */
const QUIET = 4;

/** The upper half of a character cell in the foreground's color; the background's shows in the lower. */
const UPPER_HALF = "▀";

/** The palette's black and white no theme changes. */
const DARK = 16;
const LIGHT = 231;

/** `text`'s QR code as lines to print, or `undefined` when `columns` can't hold it (a wrapped code can't be scanned). */
export function terminalQr(text: string, columns: number): readonly string[] | undefined {
	const modules = qrCode({ text });
	const size = modules.length + 2 * QUIET;
	if (size > columns) return undefined;
	const colorAt = (x: number, y: number) => (modules[y - QUIET]?.[x - QUIET] === true ? DARK : LIGHT);
	const lines: string[] = [];
	for (let y = 0; y < size; y += 2) {
		let line = "";
		for (let x = 0; x < size; x++) line += `\x1b[38;5;${colorAt(x, y)};48;5;${colorAt(x, y + 1)}m${UPPER_HALF}`;
		lines.push(`${line}\x1b[0m`);
	}
	return lines;
}
