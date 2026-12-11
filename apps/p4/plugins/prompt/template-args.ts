// A prompt template's arguments filled in, by pi's rules (pi's `docs/prompt-templates.md`, "Arguments"): the
// arguments a person typed are split as a shell would (quotes start only at an argument's start, so `doesn't` stays a
// word; a quote with no closing match is text; inside quotes a backslash keeps the same quote character), then the
// template's `$1`, `$@`, `$ARGUMENTS`, `${N:-default}`, `${@:-default}`, `${@:N}` and `${@:N:L}` are replaced, once:
// an argument or default holding a placeholder stays as written. Two things pi doesn't do: the arguments no
// placeholder uses are kept, on a line of their own after the filled text, in the order typed (pi drops them); and a
// chip's words (`@label`, a span of the arguments) are one piece of text inside an argument, never split or read for
// quotes, whose place in the filled text is reported: where its argument first appears, or in the line of unused
// ones, so each chip lands exactly once. Pure.

/** A chip's words in the arguments: from `at` to `end` (offsets into the arguments' text). */
export type Span = { readonly at: number; readonly end: number };

/** A template filled in: its text, and where each span given (by its index) starts in it. */
export type Filled = { readonly text: string; readonly spans: readonly number[] };

/** One argument: its text, and the spans in it (by index) with their offsets in that text. */
type Arg = { readonly text: string; readonly spans: readonly { readonly index: number; readonly at: number }[] };

/**
 * Every placeholder, in one pass (so nothing filled in is read again): a default (`${N:-…}`, `${@:-…}`,
 * `${ARGUMENTS:-…}`), a slice (`${@:N}`, `${@:N:L}`), or a plain one (`$N`, `$@`, `$ARGUMENTS`).
 */
const PLACEHOLDER = /\$\{(\d+|ARGUMENTS|@):-([^}]*)\}|\$\{@:(\d+)(?::(\d+))?\}|\$(ARGUMENTS|@|\d+)/g;

/**
 * `body` with its placeholders filled from `args`, the arguments as typed (split as a shell would, each of `spans` one
 * piece of text: sorted, not overlapping), the unused arguments on a line after it; and where each span landed.
 */
export function fillTemplate(body: string, args: string, spans: readonly Span[]): Filled {
	const split = splitArgs(args, spans);
	const all = split.map(({ text }) => text).join(" ");
	const used = new Set<number>();
	const firstAt: (number | undefined)[] = [];
	let text = "";
	/** Puts arguments `from` to `to` (exclusive) in the text, joined by spaces, and marks them used. */
	const put = (from: number, to: number) => {
		for (let index = from; index < Math.min(to, split.length); index++) {
			if (index > from) text += " ";
			firstAt[index] ??= text.length;
			used.add(index);
			text += split[index]!.text;
		}
	};
	let last = 0;
	for (const match of body.matchAll(PLACEHOLDER)) {
		text += body.slice(last, match.index);
		last = match.index + match[0].length;
		const [, target, fallback, from, length, plain] = match;
		if (target !== undefined) {
			const every = target === "@" || target === "ARGUMENTS";
			const value = every ? all : split[Number(target) - 1]?.text;
			const [first, end] = every ? [0, split.length] : [Number(target) - 1, Number(target)];
			// A default's text matched with its target: `fallback` is there whenever `target` is. An empty argument
			// the default stands for is used too: it adds nothing to the unused ones.
			if (value === undefined || value === "") {
				text += fallback!;
				for (let index = first; index < Math.min(end, split.length); index++) used.add(index);
			} else put(first, end);
		} else if (from !== undefined) {
			// `${@:0}` is every argument, as in bash: they start at 1.
			const start = Math.max(0, Number(from) - 1);
			put(start, length === undefined ? split.length : start + Number(length));
		} else if (plain === "@" || plain === "ARGUMENTS") put(0, split.length);
		else if (Number(plain) >= 1) put(Number(plain) - 1, Number(plain));
	}
	text += body.slice(last);
	const unused = split.flatMap((_arg, index) => (used.has(index) ? [] : [index]));
	if (unused.length > 0) {
		text += "\n";
		for (const [n, index] of unused.entries()) {
			if (n > 0) text += " ";
			firstAt[index] = text.length;
			text += split[index]!.text;
		}
	}
	const landed: number[] = [];
	for (const [index, arg] of split.entries())
		for (const span of arg.spans) landed[span.index] = firstAt[index]! + span.at;
	return { text, spans: landed };
}

/** `args` split into arguments as a shell would, by pi's quoting rules, each of `spans` text of one (the file's head). */
function splitArgs(args: string, spans: readonly Span[]): Arg[] {
	const spanAt = new Map(spans.map((span, index) => [span.at, { index, end: span.end }]));
	const split: Arg[] = [];
	let current = "";
	let inCurrent: { index: number; at: number }[] = [];
	// Whether an argument started: a quoted empty one ("" or '') is an argument too.
	let started = false;
	let quote: string | undefined;
	// Where the open quote started: an unclosed one is read again from there as text.
	let quoteAt = 0;
	for (let i = 0; i < args.length; i++) {
		const char = args[i]!;
		const span = spanAt.get(i);
		if (span !== undefined) {
			inCurrent.push({ index: span.index, at: current.length });
			current += args.slice(i, span.end);
			started = true;
			i = span.end - 1;
		} else if (quote !== undefined) {
			if (char === "\\" && args[i + 1] === quote) {
				current += quote;
				i++;
			} else if (char === quote) quote = undefined;
			else current += char;
		} else if ((char === '"' || char === "'") && !started) {
			quote = char;
			quoteAt = i;
			started = true;
		} else if (/\s/.test(char)) {
			if (started) {
				split.push({ text: current, spans: inCurrent });
				current = "";
				inCurrent = [];
				started = false;
			}
		} else {
			current += char;
			started = true;
		}
		if (quote !== undefined && i === args.length - 1) {
			// Unclosed: its quote is text, and what follows is read again without it (`current` was empty when it
			// opened, as quotes open only an argument, so the spans read since are read again too).
			quote = undefined;
			current = args[quoteAt]!;
			inCurrent = [];
			i = quoteAt;
		}
	}
	if (started) split.push({ text: current, spans: inCurrent });
	return split;
}
