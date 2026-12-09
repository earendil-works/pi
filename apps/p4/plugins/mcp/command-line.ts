// A stdio server's command line as a person types it (`npx -y @scope/server /some/path`) and as the server stores it
// (the program and its arguments): split at spaces, a word in single quotes taken as it is, one in double quotes with
// `\"` and `\\` inside, a backslash outside quotes taking the next character as it is, as a shell reads it; no
// variables, globs or operators. Written back with single quotes around a word that needs them, so it reads back the
// same.

/** A command line's words: the program, then its arguments. */
export type CommandWords = { readonly command: string; readonly args: readonly string[] };

/** The words of `line`; `undefined` with no word, or with a quote left open or a backslash at the end. */
export function parseCommandLine(line: string): CommandWords | undefined {
	const words: string[] = [];
	let word: string | undefined;
	let quote: "'" | '"' | undefined;
	for (let at = 0; at < line.length; at++) {
		const char = line[at]!;
		if (quote === "'") {
			if (char === "'") quote = undefined;
			else word += char;
		} else if (quote === '"') {
			if (char === '"') quote = undefined;
			else if (char === "\\" && (line[at + 1] === '"' || line[at + 1] === "\\")) word += line[++at];
			else word += char;
		} else if (/\s/.test(char)) {
			if (word !== undefined) words.push(word);
			word = undefined;
		} else if (char === "'" || char === '"') {
			quote = char;
			word ??= "";
		} else if (char === "\\") {
			if (at + 1 === line.length) return undefined;
			word = (word ?? "") + line[++at];
		} else {
			word = (word ?? "") + char;
		}
	}
	if (quote !== undefined) return undefined;
	if (word !== undefined) words.push(word);
	const [command, ...args] = words;
	return command === undefined ? undefined : { command, args };
}

/** `words` as one line that `parseCommandLine` reads back as them. */
export function formatCommandLine({ command, args }: CommandWords): string {
	return [command, ...args].map(quoted).join(" ");
}

/** `word` as a command line writes it: in single quotes when it is empty or holds a space, a quote or a backslash. */
function quoted(word: string): string {
	return word !== "" && !/[\s'"\\]/.test(word) ? word : `'${word.replaceAll("'", `'"'"'`)}'`;
}
