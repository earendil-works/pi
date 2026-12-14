// The skill mention type (`pi.prompt.skill`, target §6 and §18, "Mentions"): a skill, by its name, as the skills found
// where the conversation works name it. A message names one ("@commit the staged files") and the agent reads the
// skill's text in pi's skill block. Shared by the page side (`skill-mention-web.tsx`: the `@` source) and the worker
// side (`skill-expansion.ts`). Data only.

import { checkValue, obj, type Static, str } from "@earendil-works/p4/v1";
import { defineMentionType } from "@earendil-works/p4/v1/mentions";
import { promptPlugin } from "./plugin.ts";

/** What a skill mention names: a skill's name. Wire input and stored data: the worker checks it before reading it. */
export const SkillSubject = obj({ name: str({ min: 1, max: 200 }) });

/** What a skill mention names (see `SkillSubject`). */
export type SkillSubject = Static<typeof SkillSubject>;

/** A skill found where the conversation works: the `@` completion of skill names. */
export const SkillMention = defineMentionType(promptPlugin.id("skill"), SkillSubject);

/** Whether a skill named `name` can be mentioned: its name is one a mention takes (`SkillSubject`), so a send keeps it. */
export function isMentionable(name: string): boolean {
	return checkValue(SkillSubject, { name }) === undefined;
}
