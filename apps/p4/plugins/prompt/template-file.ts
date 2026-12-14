// A prompt template file read as pi reads it (`loadTemplateFromFile`): its frontmatter (`frontmatter.ts`) gives the
// template's `description`, else its body's first non-empty line stands for it (cut to 60 characters, `...` marking a
// cut), and its `argument-hint` (optional); the rest, trimmed, is its body, the text a send fills in. Any other key is
// ignored. The template's name is its file's (`templates-found.ts`).

import { frontmatterOf, nonEmpty } from "./frontmatter.ts";

/**
 * Whether `name` (a template file's, less `.md`) can be typed after `/`: one word, as a send reads the command (its
 * first word is the name, the rest its arguments), so `review all.md` or `.md` is no template a person can pick.
 */
export function isCommandName(name: string): boolean {
	return /^\S+$/.test(name);
}

/** What a template file says: its description (`""` with neither a field nor a line), its argument hint, its body. */
export type TemplateFile = {
	readonly description: string;
	readonly argumentHint: string | undefined;
	readonly body: string;
};

/** `text`, a template file's whole text, as pi reads it (see the file's head). */
export function templateFile(text: string): TemplateFile {
	const { fields, body } = frontmatterOf(text);
	return {
		description: nonEmpty(fields.get("description")) ?? firstLine(body),
		argumentHint: nonEmpty(fields.get("argument-hint")),
		body,
	};
}

/** How much of the first line stands for a description, as pi cuts it. */
const LINE_MAX = 60;

/** `body`'s first non-empty line, cut as pi cuts it; `""` without one. */
function firstLine(body: string): string {
	const line = body.split("\n").find((one) => one.trim() !== "") ?? "";
	return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX)}...` : line;
}
