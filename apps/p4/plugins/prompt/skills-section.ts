// The skills kind's prompt section (`skills`, untagged: the text is pi's own): the skills found where the request's
// conversation works (`SkillsHeld`), those the nearest skills thing the agent holds offers by its switches
// (`offered.ts`: one per name, a name clash settled after the switches), less those whose file says
// `disable-model-invocation: true`, in the order they were found (project ones first). The text is pi's
// `formatSkillsForPrompt` with the read tool: a few lines on how to use them, then `<available_skills>` with each one's
// name, description and file (`location`). No skill, or no skills thing held: the section is left out, as pi sends
// nothing. The text changes only when what it lists does (the list keeps its order between looks). A thing that goes
// away keeps its last switches here until the harness gives the part again without it (plugins.md §7).

import { withTicks } from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import type { PromptSection } from "@earendil-works/p4/v1/worker";
import type { HeldThing } from "@earendil-works/p4/v1/worker/harness";
import type { SkillsKind } from "./contract.ts";
import { offered } from "./offered.ts";
import type { SkillsHeld } from "./skills-held.ts";
import type { Skill } from "./skills-list.ts";

/** The section of `nearest`, the nearest skills thing the agent holds (`undefined`: none), over the lists `held` keeps. */
export function skillsSection(nearest: HeldThing<typeof SkillsKind> | undefined, held: SkillsHeld): PromptSection {
	return {
		key: "skills",
		tag: false,
		render: async ({ conversationId }, context) => {
			const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
			if (read === undefined || conversationId === undefined) return undefined;
			const location = await held.location(conversationKey(conversationId), context);
			const found = location === undefined ? undefined : await held.at(location, context);
			const switches = { user: read.user.value, project: read.project.value };
			const listed = offered(found?.skills ?? [], switches).offered.filter((skill) => !skill.disableModelInvocation);
			return listed.length === 0 ? undefined : skillsText(listed);
		},
	};
}

/** `skills` as pi lists them for a model with the read tool (`formatSkillsForPrompt`). */
export function skillsText(skills: readonly Skill[]): string {
	return [
		"The following skills provide specialized instructions for specific tasks.",
		"Use the read tool to load a skill's file when the task matches its description.",
		"Resolve relative paths against the skill's directory (parent of SKILL.md). Use absolute paths in tool calls.",
		"",
		"<available_skills>",
		...skills.flatMap((skill) => [
			"  <skill>",
			`    <name>${escapeXml(skill.name)}</name>`,
			`    <description>${escapeXml(skill.description)}</description>`,
			`    <location>${escapeXml(skill.path)}</location>`,
			"  </skill>",
		]),
		"</available_skills>",
	].join("\n");
}

/** `text` in XML, as pi escapes it. */
function escapeXml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}
