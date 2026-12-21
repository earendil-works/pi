// A prompt template file read as pi reads it (`loadTemplateFromFile`). The template's name is its file's.

import { COMPACT_COMMAND } from "@earendil-works/pi-roam/v1/sessions";
import { frontmatterOf, nonEmpty } from "./frontmatter.ts";

/**
 * Why template `name` (its file's, less `.md`) is no pick, if it is none: `untypable`, `/` can't type it (one word, as a
 * send reads the command: its first word is the name, the rest its arguments, so `review all.md` or `.md` is none);
 * `command`, the composer's own command takes the name (`/compact`: pi's built-ins win over templates).
 */
export function unpickable(name: string): "untypable" | "command" | undefined {
	if (!/^\S+$/.test(name)) return "untypable";
	return name === COMPACT_COMMAND ? "command" : undefined;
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
