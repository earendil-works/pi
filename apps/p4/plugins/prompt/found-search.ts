// How the prompt plugin's composer completions rank what is found where the composer's agent works, skills
// (`matchingSkills`, the `@` source) and prompt templates (`matchingTemplates`, the `/` source) alike: each ranks by its
// name, and by its description where a word, a prefix or a part of it matches (`rankLabel`), never by letters merely in
// order (a long description has most letters in some order); a bare query lists all, in the order found. Only those the
// switches in effect offer are listed (`offered.ts`: one per name, after the switches). Each item is labelled by its
// name; a skill's hint is its description, a template's its argument hint before its description. A skill whose name
// no mention takes, or a template whose name `/` can't type, is never offered. What is offered is worked out once per
// list and switches (`offeredSkills`, `offeredTemplates`), the matching per query. Pure: the page's sources and their
// tests call it.

import { rankLabel } from "@earendil-works/p4/v1/mentions";
import type { SourceItem } from "@earendil-works/p4/v1/web/mentions";
import type { TextItem } from "@earendil-works/p4/v1/web/transcript";
import { offered, type Switches } from "./offered.ts";
import { isMentionable, type SkillSubject } from "./skill-mention.ts";
import type { Skill } from "./skills-list.ts";
import { isCommandName } from "./template-file.ts";
import type { Template } from "./templates-list.ts";

/** The skills of `skills` that `switches` offer and a mention can name (`isMentionable`), in the order found. */
export function offeredSkills<S extends Skill>(skills: readonly S[], switches: Switches): readonly S[] {
	return offered(skills, switches).offered.filter(({ name }) => isMentionable(name));
}

/**
 * The skills of `skills` (offered, `offeredSkills`) matching `query` by name, or by description from
 * `DESCRIPTION_MIN`; for a bare query every one, in the order found. Best first, at most 20.
 */
export function matchingSkills(skills: readonly Skill[], query: string): readonly SourceItem<SkillSubject>[] {
	return matching(skills, query, ({ name, description }, score) => ({
		key: name,
		label: name,
		score,
		subject: { name },
		hint: description,
	}));
}

/** The prompt templates of `templates` that `switches` offer and `/` can type (`isCommandName`), in the order found. */
export function offeredTemplates<T extends Template>(templates: readonly T[], switches: Switches): readonly T[] {
	return offered(templates, switches).offered.filter(({ name }) => isCommandName(name));
}

/**
 * The prompt templates of `templates` (offered, `offeredTemplates`) matching `query` as `matchingSkills` does; a pick
 * inserts `/<name> `, the space given: the composer adds none at the end of the text.
 */
export function matchingTemplates(templates: readonly Template[], query: string): readonly TextItem[] {
	return matching(templates, query, ({ name, description, argumentHint }, score) => ({
		key: name,
		label: name,
		score,
		insert: `/${name} `,
		hint: argumentHint === undefined ? description : `${argumentHint} · ${description}`,
	}));
}

/** What an offered skill and an offered template both have: a name and a description. */
type Offered = { readonly name: string; readonly description: string };

/** The lowest score a description's match counts with: a part of it, a word or a prefix; not letters in order. */
const DESCRIPTION_MIN = 50;

/** How many items a source reports at most: the mentions plugin's bound per source. */
const ITEMS_MAX = 20;

/**
 * The offered `entries` that match `query` (see the file's head), each made an item by `item`: by score, best first,
 * those of one score in the order found (the sort is stable; a bare query scores every one alike).
 */
function matching<T extends Offered, I extends { readonly score: number }>(
	entries: readonly T[],
	query: string,
	item: (entry: T, score: number) => I,
): readonly I[] {
	const items: I[] = [];
	for (const entry of entries) {
		const byDescription = rankLabel(query, entry.description);
		const score = Math.max(rankLabel(query, entry.name), byDescription >= DESCRIPTION_MIN ? byDescription : 0);
		if (score > 0) items.push(item(entry, score));
	}
	return items.sort((a, b) => b.score - a.score).slice(0, ITEMS_MAX);
}
