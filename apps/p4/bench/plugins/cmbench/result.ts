// How the code-mode bench's faux model checks a script's result (`worker.ts`): the tool result Durable's `codemode`
// gives is a header item (`Script completed`, the wall time, `Output:`), then the output, where a returned string is
// a text item of its own. The bench's fixed scripts print nothing and return one string, so their whole output after
// the header must be that string: a wrong value with the right prefix (`2,4,60` for `2,4,6`) fails, as a failed
// script does.

/** A tool result as the faux model reads it: its content, and whether it is an error. */
export type ScriptResult = { readonly content: unknown; readonly isError?: boolean };

/** The text of a message's content: a string, or its text parts joined. */
export const textOf = (content: unknown): string =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.map((part: { type?: string; text?: string }) => (part.type === "text" ? part.text : "")).join("")
			: "";

/** Whether `result` is a script that completed with `expected` as its whole output. */
export function scriptGave(result: ScriptResult, expected: string): boolean {
	if (result.isError === true || !Array.isArray(result.content)) return false;
	const [header, ...output] = result.content as readonly { type?: string; text?: string }[];
	return (
		header?.type === "text" && header.text?.startsWith("Script completed\n") === true && textOf(output) === expected
	);
}
