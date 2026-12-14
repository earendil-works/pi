// A `SKILL.md` file read as pi reads it: its frontmatter (`frontmatter.ts`) gives the skill's `name`, `description` and
// `disable-model-invocation`; the rest, trimmed, is its body. Any other key is ignored.

import { frontmatterOf, nonEmpty } from "./frontmatter.ts";

/** What a skill file says: its frontmatter's fields (each `undefined` when absent or empty) and its body. */
export type SkillFile = {
	readonly name: string | undefined;
	readonly description: string | undefined;
	readonly disableModelInvocation: boolean;
	readonly body: string;
};

/** `text`, a `SKILL.md`'s whole text, as pi reads it (see the file's head). */
export function skillFile(text: string): SkillFile {
	const { fields, body } = frontmatterOf(text);
	return {
		name: nonEmpty(fields.get("name")),
		description: nonEmpty(fields.get("description")),
		disableModelInvocation: TRUE.has(fields.get("disable-model-invocation") ?? ""),
		body,
	};
}

/** YAML's words for true. */
const TRUE: ReadonlySet<string> = new Set(["true", "True", "TRUE"]);
