// The skill mention type on the session's worker (target §6, "Mentions"): a mentioned skill, looked up by its name in
// the skills found where the conversation works (the worker's `SkillsHeld`, the same list the prompt's section reads,
// whatever the skills thing's switches say: a person naming one asks for it), its `SKILL.md` read through the
// environment the conversation's tools get there, as the agents. It expands to pi's skill block: `<skill name
// location>`, the folder its references are relative to, and the file's text without its frontmatter. A name not found
// there, or a conversation with no machine for its tools, is unavailable, saying why; a file that can't be read fails.

import type { Context, FacetSelf } from "@earendil-works/p4/v1";
import {
	type Availability,
	type ExpandAt,
	type Expanded,
	mentionExpander,
	type ToolsAt,
} from "@earendil-works/p4/v1/worker/mentions";
import { skillFile } from "./skill-file.ts";
import { SkillMention, type SkillSubject } from "./skill-mention.ts";
import type { SkillsHeld } from "./skills-held.ts";
import type { Skill } from "./skills-list.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/** Why a skill mention is unavailable to a conversation with no machine for its tools (the model reads it). */
export const NO_MACHINE = "this conversation has no machine to read skills on";

/** Why a skill mention is unavailable when no skill of its name is found where the conversation works. */
export const NOT_FOUND = "no skill of this name is found where this conversation works";

/** Why a skill mention failed: its file could not be read (a fixed reason, never the machine's words). */
const UNREADABLE = "its SKILL.md could not be read";

/** Registers the skill mention type's worker side over the lists `held` keeps. */
export function skillMentionWorker(self: FacetSelf, held: SkillsHeld): void {
	mentionExpander(self, SkillMention, {
		available: async (subject, at, ctx) =>
			(await skillAt(subject, at, held, ctx)).kind === "skill" ? READABLE : UNAVAILABLE,
		expand: async (subject, at, _budget, ctx) => {
			const found = await skillAt(subject, at, held, ctx);
			return found.kind === "skill" ? expanded(found.skill, found.tools, ctx) : found;
		},
	});
}

/** A mentioned skill where the conversation works, with its tools there; else why it is unavailable. */
type Found =
	| { readonly kind: "skill"; readonly skill: Skill; readonly tools: ToolsAt }
	| { readonly kind: "unavailable"; readonly reason: string };

/** `subject`'s skill where the conversation of `at` works, in the lists `held` keeps (see `Found`). */
async function skillAt(subject: SkillSubject, at: ExpandAt, held: SkillsHeld, context: Context): Promise<Found> {
	const tools = await at.tools(context);
	if (tools === undefined) return { kind: "unavailable", reason: NO_MACHINE };
	const skill = (await held.at(tools.location, context))?.skills.find(({ name }) => name === subject.name);
	return skill === undefined ? { kind: "unavailable", reason: NOT_FOUND } : { kind: "skill", skill, tools };
}

/** `skill`'s block, its file read through `tools`' environment: pi's skill block. */
async function expanded(skill: Skill, tools: ToolsAt, context: Context): Promise<Expanded> {
	const text = await tools.env.readTextFile(skill.path, context);
	const folder = await tools.env.joinPath([skill.path, ".."], context);
	if (!text.ok || !folder.ok) return { kind: "failed", reason: UNREADABLE };
	const body = skillFile(text.value).body;
	const block = `<skill name="${skill.name}" location="${skill.path}">\nReferences are relative to ${folder.value}.\n\n${body}\n</skill>`;
	return {
		kind: "expanded",
		attributes: [
			["name", skill.name],
			["path", skill.path],
		],
		content: [{ type: "text", text: block }],
	};
}
