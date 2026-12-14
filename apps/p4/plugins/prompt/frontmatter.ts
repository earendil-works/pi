// A Markdown file's frontmatter read as pi reads it (`skill-file.ts`, `template-file.ts`): the part between a first
// line `---` and the next line starting `---`, its fields, and the rest, trimmed, as the body; without one the whole
// text is the body. The frontmatter is YAML; the plugins have no YAML library, so this reads the part of YAML these
// files use: top-level `key: value` lines, a plain value (its indented lines after it folded in with spaces, a ` #`
// comment dropped), a single- or double-quoted one, and a block one (`|` keeps its lines, `>` folds them). Nested keys
// are ignored.

/** A file's frontmatter fields, each its value as text, and its body. */
export type Frontmatter = { readonly fields: ReadonlyMap<string, string>; readonly body: string };

/** `text`, a Markdown file's whole text, split into its frontmatter's fields and its body (see the file's head). */
export function frontmatterOf(text: string): Frontmatter {
	const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const end = normalized.startsWith("---") ? normalized.indexOf("\n---", 3) : -1;
	if (end === -1) return { fields: NO_FIELDS, body: normalized };
	return { fields: fieldsOf(normalized.slice(4, end)), body: normalized.slice(end + 4).trim() };
}

/** The fields of a file without frontmatter. */
const NO_FIELDS: ReadonlyMap<string, string> = new Map();

/** `value` unless it is blank: pi takes a field of only spaces as none. */
export function nonEmpty(value: string | undefined): string | undefined {
	return value === undefined || value.trim() === "" ? undefined : value;
}

/** A top-level key and the rest of its line. */
const KEY_LINE = /^([A-Za-z0-9_-]+):(?:[ \t]+(.*))?$/;

/** The top-level fields of frontmatter `yaml`, each its value as text. */
function fieldsOf(yaml: string): ReadonlyMap<string, string> {
	const fields = new Map<string, string>();
	const lines = yaml.split("\n");
	for (let at = 0; at < lines.length; at++) {
		const key = KEY_LINE.exec(lines[at]!);
		if (key === null) continue;
		// The lines under it: blank or indented.
		const under: string[] = [];
		while (at + 1 < lines.length && /^(\s|$)/.test(lines[at + 1]!)) under.push(lines[++at]!);
		fields.set(key[1]!, fieldValue((key[2] ?? "").trim(), under));
	}
	return fields;
}

/** A field's value as text: `first` the rest of its key's line, `under` the lines under it. */
function fieldValue(first: string, under: readonly string[]): string {
	if (/^[|>][+-]?\d*$/.test(first)) return block(first.startsWith("|"), under);
	const whole = [first, ...under.map((line) => line.trim())].filter((part) => part !== "").join(" ");
	if (whole.startsWith('"')) return doubleQuoted(whole);
	if (whole.startsWith("'")) return whole.slice(1, closingQuote(whole)).replaceAll("''", "'");
	return whole.replace(/\s+#.*$/, "");
}

/** A block value's text: its lines less their common indent, kept (`literal`, `|`) or folded with spaces (`>`). */
function block(literal: boolean, under: readonly string[]): string {
	const indents = under.filter((line) => line.trim() !== "").map((line) => /^\s*/.exec(line)![0].length);
	const indent = Math.min(...indents);
	const lines = under.map((line) => line.slice(indent));
	return (literal ? lines.join("\n") : lines.map((line) => (line === "" ? "\n" : line)).join(" ")).trim();
}

/** A double-quoted value's text, up to its closing quote, its escapes read as JSON reads them (YAML has a few more). */
function doubleQuoted(whole: string): string {
	let at = 1;
	while (at < whole.length && whole[at] !== '"') at += whole[at] === "\\" ? 2 : 1;
	const inner = whole.slice(1, at);
	try {
		return JSON.parse(`"${inner}"`);
	} catch {
		return inner;
	}
}

/** Where a single-quoted value's closing quote is (a doubled one is a quote inside it); its end when it has none. */
function closingQuote(whole: string): number {
	let at = 1;
	while (at < whole.length && !(whole[at] === "'" && whole[at + 1] !== "'")) at += whole[at] === "'" ? 2 : 1;
	return at;
}
