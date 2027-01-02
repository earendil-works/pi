// A row's height before it was ever drawn, from its text. A wrong one moves nobody (`free-list.ts`): it makes the scroll bar's size
// and how many rows are drawn at once in a throw a little wrong, no more. What rows of a kind turned out to be corrects
// the next ones.

/** The app's text: a character's width, a line's height; code's. */
const CHAR = 7.4;
const LINE = 24;
const CODE_LINE = 20;
/** A row's own room above and below. */
const AROUND = 16;
/** A long message of the reader's is folded at about this height. */
const FOLDED = 280;

export class Guesses {
	/** Per kind: heights measured and guessed, added up. */
	readonly #seen = new Map<string, { measured: number; guessed: number }>();

	of(kind: string, text: string | undefined, width: number): number {
		const seen = this.#seen.get(kind);
		const off = seen === undefined || seen.guessed < 200 ? 1 : Math.min(2, Math.max(0.5, seen.measured / seen.guessed));
		return Math.round(raw(kind, text, width) * off);
	}

	learn(kind: string, text: string | undefined, width: number, height: number): void {
		if (height === 0) return;
		const seen = this.#seen.get(kind) ?? { measured: 0, guessed: 0 };
		seen.measured += height;
		seen.guessed += raw(kind, text, width);
		this.#seen.set(kind, seen);
	}
}

function raw(kind: string, text: string | undefined, width: number): number {
	if (text === undefined) return 44;
	if (kind === "user") return AROUND + 30 + Math.min(FOLDED, markdown(text, width * 0.75));
	return AROUND + markdown(text, width);
}

/** The height of `text` as Markdown, `width` wide: lines counted, nothing parsed. */
function markdown(text: string, width: number): number {
	const columns = Math.max(20, Math.floor(width / CHAR));
	let height = 0;
	let code = false;
	let blank = true;
	for (const line of text.split("\n")) {
		if (line.startsWith("```")) {
			code = !code;
			height += 20;
			blank = false;
		} else if (code) height += CODE_LINE;
		else if (line.trim() === "") {
			if (!blank) height += 16;
			blank = true;
		} else {
			if (line.startsWith("|")) height += /^\|[\s:|-]+$/.test(line) ? 0 : 41;
			else if (line.startsWith("#")) height += 36;
			else height += LINE * Math.ceil(line.length / columns);
			blank = false;
		}
	}
	return height;
}
