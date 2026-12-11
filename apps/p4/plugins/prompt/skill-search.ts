// How the skill mention's `@` source ranks the skills found where the composer's agent works (`matchingSkills`): a skill
// ranks by its name, and by its description where a word, a prefix or a part of it matches (`rankLabel`), never by
// letters merely in order (a long description has most letters in some order); a bare `@` lists all, in the order
// found. Each item is labelled by the skill's name, its hint the description. Pure: the page's source and its tests
// call it.

import { rankLabel } from "@earendil-works/p4/v1/mentions";
import type { SourceItem } from "@earendil-works/p4/v1/web/mentions";
import type { SkillsSwitches } from "./contract.ts";
import type { SkillSubject } from "./skill-mention.ts";
import type { FoundSkills } from "./skills-list.ts";

/** The lowest score a description's match counts with: a part of it, a word or a prefix; not letters in order. */
const DESCRIPTION_MIN = 50;

/** How many items a source reports at most: the mentions plugin's bound per source. */
const ITEMS_MAX = 20;

/**
 * The skills of `found` that `switches` turn on, matching `query` by name, or by description from `DESCRIPTION_MIN`;
 * for a bare query every one, in the order found. Best first, at most 20.
 */
export function matchingSkills(
	found: FoundSkills,
	switches: SkillsSwitches,
	query: string,
): readonly SourceItem<SkillSubject>[] {
	const items: SourceItem<SkillSubject>[] = [];
	for (const [at, { name, description, source }] of found.skills.entries()) {
		if (!switches[source]) continue;
		const byDescription = rankLabel(query, description);
		const score = Math.max(rankLabel(query, name), byDescription >= DESCRIPTION_MIN ? byDescription : 0);
		// A bare query scores every name 1: all listed, nudged so the group keeps the order found.
		if (score > 0)
			items.push({ key: name, subject: { name }, label: name, hint: description, score: score - at / 1_000 });
	}
	return items.sort((a, b) => b.score - a.score).slice(0, ITEMS_MAX);
}
