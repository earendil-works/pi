// Terminal output as the agents read it: plain text, line by line as a terminal would show it, without escape
// sequences. A carriage return starts the line over (a progress bar keeps its final state), a backspace steps back,
// erase-in-line clears; tabs and line feeds stay, other control characters go.

const ESC = "\x1b";
const BEL = "\x07";
/** ST, a string's end in its C1 form. */
const ST = "\x9c";

/** The C1 controls that introduce a sequence, by the character their escape form puts after ESC. */
const C1_INTRODUCERS: Readonly<Record<number, string>> = {
	155: "[",
	157: "]",
	144: "P",
	152: "X",
	158: "^",
	159: "_",
};

/**
 * `input` as plain text: escape sequences removed (CSI, OSC, DCS, SOS, PM, APC, two- and three-byte escapes, C1
 * controls), each line as it ends up on screen; trailing spaces of finished lines trimmed (the last line, where the
 * cursor is, keeps them: a prompt).
 */
export function plainText(input: string): string {
	const lines: string[] = [];
	let line: string[] = [];
	let column = 0;
	const chars = [...input];
	const eraseInLine = (params: string) => {
		// 0 (or none): to the end; 1: to the start; 2: the whole line.
		if (params === "" || params === "0") line.length = Math.min(line.length, column);
		else if (params === "1") for (let at = 0; at < column && at < line.length; at++) line[at] = " ";
		else if (params === "2") line = new Array<string>(column).fill(" ");
	};
	const onCsi = (final: string, params: string) => {
		if (final === "K") eraseInLine(params);
	};
	for (let index = 0; index < chars.length; index++) {
		const char = chars[index] as string;
		const code = char.codePointAt(0) as number;
		if (char === ESC) {
			index = skipEscape(chars, index, onCsi);
		} else if (char === "\n") {
			lines.push(line.join("").replace(/\s+$/, ""));
			line = [];
			column = 0;
		} else if (char === "\r") {
			column = 0;
		} else if (char === "\b") {
			column = Math.max(0, column - 1);
		} else if (char === "\t" || (code >= 0x20 && code !== 0x7f && (code < 0x80 || code >= 0xa0))) {
			line[column] = char;
			column++;
		} else if (C1_INTRODUCERS[code] !== undefined) {
			index = skipSequence(chars, index, C1_INTRODUCERS[code], onCsi);
		}
		// Other control characters carry nothing.
	}
	lines.push(line.join(""));
	return lines.join("\n");
}

/**
 * Skips the escape sequence at `chars[index]` (ESC) and answers the index of its last character; `onCsi` hears each
 * CSI's final character and parameters.
 */
function skipEscape(chars: readonly string[], index: number, onCsi: (final: string, params: string) => void): number {
	const kind = chars[index + 1];
	if (kind === undefined) return index;
	if (kind === "[" || kind === "]" || kind === "P" || kind === "X" || kind === "^" || kind === "_") {
		return skipSequence(chars, index + 1, kind, onCsi);
	}
	// ESC with intermediates (a charset's `ESC ( B`), then a final character; or ESC and one character.
	let at = index + 1;
	while (at < chars.length) {
		const code = (chars[at] as string).codePointAt(0) as number;
		if (code < 0x20 || code > 0x2f) break;
		at++;
	}
	return Math.min(at, chars.length - 1);
}

/**
 * Skips a CSI (`kind` `[`) or a string (OSC, DCS, SOS, PM, APC) whose introducer is at `chars[index]`, and answers the
 * index of its last character. A string ends with ST (ESC \ or its C1 form); OSC also with BEL.
 */
function skipSequence(
	chars: readonly string[],
	index: number,
	kind: string,
	onCsi: (final: string, params: string) => void,
): number {
	if (kind === "[") {
		let params = "";
		for (let at = index + 1; at < chars.length; at++) {
			const char = chars[at] as string;
			const code = char.codePointAt(0) as number;
			if (code >= 0x40 && code <= 0x7e) {
				onCsi(char, params);
				return at;
			}
			params += char;
		}
		return chars.length - 1;
	}
	for (let at = index + 1; at < chars.length; at++) {
		const char = chars[at];
		if (char === ST || (kind === "]" && char === BEL)) return at;
		if (char === ESC && chars[at + 1] === "\\") return at + 1;
	}
	return chars.length - 1;
}
