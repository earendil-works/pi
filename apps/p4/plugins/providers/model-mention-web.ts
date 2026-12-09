// The model choice's mention types on the page (target §18, "Mentions on the page"): the `@` sources of models and of
// thinking levels, each a group of its own. Models: those the session's agents may use (`useSessionModels`; on a
// new-session screen, those its agents would get, `useNewSessionModels`), held whole once per page and shared with the
// composer's model picker, ranked at each keystroke by the model's name, its id, and its provider's name with its name
// (`rankLabel`), the newest first among equal matches, labelled by the model's name, its hint the provider's name.
// Thinking levels: Durable's levels in order, labelled `thinking <level>`. Both list only what a typed query matches by a word, a prefix or a substring (a score of
// `MATCH_MIN` or more): a bare `@`, or letters merely in order, would bury people, things and files under every model.
// Neither is opened by cmd+K (`purpose: "open"`: nothing found) nor by a click on its chip, which is the generic one.

import { type FacetSelf, THINKING_LEVELS } from "@earendil-works/p4/v1";
import {
	AutoAwesomeIcon,
	mentionType,
	rankLabel,
	type SourceItem,
	type SourceProps,
	StepsIcon,
} from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { ProviderRows } from "./contract.ts";
import { useNewSessionModels, useSessionModels } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { ModelMention, type ModelSubject, ThinkingMention, type ThinkingSubject } from "./model-mention.ts";

/** Registers the model choice's mention types on the page: models, then thinking levels. */
export function modelMentionPage(self: FacetSelf): void {
	mentionType(self, ModelMention, {
		title: messages.message("modelsTitle"),
		Icon: AutoAwesomeIcon,
		Source: ModelSource,
		describe: () => messages.message("modelMention"),
	});
	mentionType(self, ThinkingMention, {
		title: messages.message("thinkingTitle"),
		Icon: StepsIcon,
		Source: ThinkingSource,
		describe: () => messages.message("thinkingMention"),
	});
}

/** The lowest score listed: a substring (`rankLabel`'s 50), a word or a prefix; letters merely in order are left out. */
const MATCH_MIN = 50;

/** How many items a source reports at most: the mentions plugin's bound per source (its `topItems`, not in `/v1/web`). */
const ITEMS_MAX = 20;

/** The models matching the query among those the session's agents may use (else a new session's here). */
function ModelSource({ query, where, purpose, report }: SourceProps<ModelSubject>) {
	// Nothing to list (cmd+K, a bare `@`): no models held or followed for it.
	const lists = purpose === "insert" && query.trim() !== "";
	const listed = useSessionModels(lists ? where.session : undefined);
	const offered = useNewSessionModels(lists && where.session === undefined ? where.workspace : undefined);
	const rows = where.session === undefined ? offered : listed;
	useEffect(() => {
		if (!lists) {
			report({ query, items: [], done: true });
			return;
		}
		// Still loading: the list waits for it, so its group takes its place. A hold refused looks the same (`useRows`
		// can't tell them apart), but the composer's person is let in on the session, or present where it is made.
		if (rows === undefined) {
			report({ query, items: [], done: false });
			return;
		}
		report({ query, items: matchingModels(rows, query), done: true });
	}, [query, lists, rows, report]);
	return null;
}

/**
 * The best models of `rows` for `query`, each by its best match among its name, its id and its provider's name; none for
 * an empty query (`rankLabel`'s 1).
 */
export function matchingModels(rows: readonly ProviderRows[], query: string): readonly SourceItem<ModelSubject>[] {
	const items: SourceItem<ModelSubject>[] = [];
	for (const { provider, providerName, models } of rows) {
		for (const info of models) {
			const score = Math.max(
				rankLabel(query, info.name),
				rankLabel(query, info.model),
				rankLabel(query, `${providerName} ${info.name}`),
			);
			if (score < MATCH_MIN) continue;
			items.push({
				// The provider's thing and the model, stable across keystrokes: two providers may offer one model id, and a
				// thing's id holds no `:`.
				key: `${provider}:${info.model}`,
				subject: { provider, model: info.model },
				label: info.name,
				hint: providerName,
				score,
			});
		}
	}
	// Among equal matches the newest first ("Claude Opus 5.5" before "Claude Opus 4.5": the higher version, as numbers),
	// as a group shows only its first few and orders equal scores by label; then each item's score is nudged below the
	// one before it (by less than any two of `rankLabel`'s whole scores differ), so the group keeps this order.
	items.sort((a, b) => b.score - a.score || NEWEST_FIRST.compare(b.label, a.label));
	return items.slice(0, ITEMS_MAX).map((item, at) => ({ ...item, score: item.score - at / 1_000 }));
}

/** Labels compared with their numbers as numbers ("4.10" after "4.9"): the newer model's name the greater. */
const NEWEST_FIRST = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * How a thinking level is labelled: `thinking <level>`, the same in every language, as the level is Durable's name and
 * the label is what the message says (`@thinking high`), which the model reads too; so no catalog text.
 */
const THINKING_LABEL = "thinking";

/** The thinking levels matching the query, in Durable's order among equal matches. */
function ThinkingSource({ query, purpose, report }: SourceProps<ThinkingSubject>) {
	useEffect(() => {
		report({ query, items: purpose === "open" ? [] : matchingLevels(query), done: true });
	}, [query, purpose, report]);
	return null;
}

/** The thinking levels matching `query` by their label; none for an empty query (`rankLabel`'s 1). */
export function matchingLevels(query: string): readonly SourceItem<ThinkingSubject>[] {
	const items: SourceItem<ThinkingSubject>[] = [];
	for (const [at, level] of THINKING_LEVELS.entries()) {
		const label = `${THINKING_LABEL} ${level}`;
		const score = rankLabel(query, label);
		// Ties keep Durable's order: the group orders by score, then by label, which would put `high` before `low`.
		if (score >= MATCH_MIN) items.push({ key: level, subject: { level }, label, score: score - at / 100 });
	}
	return items;
}
