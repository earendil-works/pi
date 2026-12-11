// How the prompt plugin's composer completions rank what is found where the composer's agent works, skills
// (`matchingSkills`, the `@` source) and prompt templates (`matchingTemplates`, the `/` source) alike: each ranks by its
// name, and by its description where a word, a prefix or a part of it matches (`rankLabel`), never by letters merely in
// order (a long description has most letters in some order); a bare query lists all, in the order found. Only those the
// switches in effect turn on are listed. Each item is labelled by its name; a skill's hint is its description, a
// template's its argument hint before its description. Pure: the page's sources and their tests call it.

import { rankLabel } from "@earendil-works/p4/v1/mentions";
import type { SourceItem } from "@earendil-works/p4/v1/web/mentions";
import type { TextItem } from "@earendil-works/p4/v1/web/transcript";
import type { SkillsSwitches, TemplatesSwitches } from "./contract.ts";
import type { SkillSubject } from "./skill-mention.ts";
import type { FoundSkills } from "./skills-list.ts";
import type { FoundTemplates } from "./templates-list.ts";

/**
 * The skills of `found` that `switches` turn on, matching `query` by name, or by description from `DESCRIPTION_MIN`;
 * for a bare query every one, in the order found. Best first, at most 20.
 */
export function matchingSkills(
	found: FoundSkills,
	switches: SkillsSwitches,
	query: string,
): readonly SourceItem<SkillSubject>[] {
	return matching(found.skills, switches, query, ({ name, description }, score) => ({
		key: name,
		label: name,
		score,
		subject: { name },
		hint: description,
	}));
}

/**
 * The prompt templates of `found` that `switches` turn on, matching `query` as `matchingSkills` does; a pick inserts
 * `/<name> `, the space given: the composer adds none at the end of the text.
 */
export function matchingTemplates(
	found: FoundTemplates,
	switches: TemplatesSwitches,
	query: string,
): readonly TextItem[] {
	return matching(found.templates, switches, query, ({ name, description, argumentHint }, score) => ({
		key: name,
		label: name,
		score,
		insert: `/${name} `,
		hint: argumentHint === undefined ? description : `${argumentHint} · ${description}`,
	}));
}

/** What both lists have: a name, a description, the switch it comes by. */
type Listed = { readonly name: string; readonly description: string; readonly source: "user" | "project" };

/** The lowest score a description's match counts with: a part of it, a word or a prefix; not letters in order. */
const DESCRIPTION_MIN = 50;

/** How many items a source reports at most: the mentions plugin's bound per source. */
const ITEMS_MAX = 20;

/** The entries `switches` turn on that match `query` (see the file's head), each made an item by `item`. */
function matching<T extends Listed, I extends { readonly score: number }>(
	entries: readonly T[],
	switches: SkillsSwitches | TemplatesSwitches,
	query: string,
	item: (entry: T, score: number) => I,
): readonly I[] {
	const items: I[] = [];
	for (const [at, entry] of entries.entries()) {
		if (!switches[entry.source]) continue;
		const byDescription = rankLabel(query, entry.description);
		const score = Math.max(rankLabel(query, entry.name), byDescription >= DESCRIPTION_MIN ? byDescription : 0);
		// A bare query scores every name 1: all listed, nudged so the group keeps the order found.
		if (score > 0) items.push(item(entry, score - at / 1_000));
	}
	return items.sort((a, b) => b.score - a.score).slice(0, ITEMS_MAX);
}
