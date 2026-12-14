// The model choice's mention types on the page (target §18, "Mentions on the page"): the `@` sources of models and of
// thinking levels, each a group of its own. Models: those the agents working in the place the source looks in may use
// (the list renders it once per place: the composer's own, then those its chips add; a model two places offer shows
// once, keyed by its provider and id): the session's own agents in its own workspace, a new session's anywhere else (a
// start screen's place, a chip's, which never names a session), held whole once per page and shared with the
// composer's model picker. Thinking levels only in the composer's own place. A bare `@` lists every model in the order the
// picker shows them before anything is typed (the nearest provider first, a provider's models by name) and every
// thinking level in Durable's order: the categories show without typing. A typed query lists only what it matches by
// a word, a prefix or a substring (a score of `MATCH_MIN` or more; letters merely in order would bury people, things
// and files under every model): a model ranked by its name, its id, and its provider's names with its name (its own,
// "Personal Radius", and its pi-ai provider's, "Radius": `rankLabel`), the newest first among equal matches, labelled
// by its name, its hint its provider's own name (so two logins of one provider are told apart); a level
// labelled `thinking <level>`. Neither is opened by cmd+K (`purpose: "open"`: nothing found). A click on a model's chip
// (the generic one) opens its provider's Settings face at the composer's place (`openProvider`: seen from there, as the
// session's agents see it); a thinking level's chip opens nothing.

import type { FacetSelf } from "@earendil-works/p4/v1";
import { THINKING_LEVELS } from "@earendil-works/p4/v1/harness";
import { type MentionWhere, rankLabel } from "@earendil-works/p4/v1/mentions";
import { AutoAwesomeIcon, StepsIcon } from "@earendil-works/p4/v1/web";
import { mentionType, type OpenAt, type SourceItem, type SourceProps } from "@earendil-works/p4/v1/web/mentions";
import { useEffect } from "react";
import type { ProviderRows } from "./contract.ts";
import { useSessionModels } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { byName } from "./model-list.ts";
import { ModelMention, type ModelSubject, ThinkingMention, type ThinkingSubject } from "./model-mention.ts";

/** Registers the model choice's mention types on the page: models, then thinking levels. */
export function modelMentionPage(self: FacetSelf): void {
	mentionType(self, ModelMention, {
		title: messages.message("modelsTitle"),
		icon: AutoAwesomeIcon,
		source: ModelSource,
		open: openProvider,
		describe: () => messages.message("modelMention"),
	});
	mentionType(self, ThinkingMention, {
		title: messages.message("thinkingTitle"),
		icon: StepsIcon,
		source: ThinkingSource,
		describe: () => messages.message("thinkingMention"),
	});
}

/** Where a model's chip opens: its provider's Settings face, seen from the composer's place. */
export function openProvider({ provider }: ModelSubject, _label: string, where: MentionWhere): OpenAt {
	return {
		kind: "target",
		target: { kind: "thing", workspace: where.workspace, thing: provider },
		to: { kind: "settings" },
	};
}

/** The lowest score a typed query lists: a substring (`rankLabel`'s 50), a word or a prefix; not letters in order. */
const MATCH_MIN = 50;

/** How many items a source reports at most: the mentions plugin's bound per source (its `topItems`, not in its contract). */
const ITEMS_MAX = 20;

/** A model's key in the list: its provider's thing and its id (two providers may offer one model id). */
function modelKey({ provider, model }: ModelSubject): string {
	// A thing's id holds no `:`.
	return `${provider}:${model}`;
}

/** The models of one place matching the query: those the agents working in its workspace may use. */
function ModelSource({ query, where, scope, purpose, report }: SourceProps<ModelSubject>) {
	// Nothing to list for cmd+K: no models held or followed for it.
	const lists = purpose === "insert";
	// A session's own agents in its own workspace; a new session's anywhere else (a chip names no session).
	const models = useSessionModels(
		lists ? scope.workspace : undefined,
		scope.workspace === where.session ? "own" : "new",
	);
	useEffect(() => {
		if (!lists) {
			report({ query, items: [], done: true });
			return;
		}
		switch (models.kind) {
			// Still loading: the list waits for it, so its group takes its place.
			case "loading":
				return report({ query, items: [], done: false });
			case "unavailable":
				return report({ query, items: [], done: true, error: models.why });
			case "failed":
				return report({ query, items: [], done: true, error: models.error });
			case "ready":
				return report({ query, items: matchingModels(models.rows, query), done: true });
		}
	}, [query, lists, models, report]);
	return null;
}

/**
 * The models of `rows` (nearest last, as the hooks answer them) for `query`: for a bare query every one, in the
 * picker's order before anything is typed (the nearest provider first, its models by name); else the best by its best
 * match among its name, its id and its provider's name, the newest first among equal matches. At most 20.
 */
export function matchingModels(rows: readonly ProviderRows[], query: string): readonly SourceItem<ModelSubject>[] {
	return query.trim() === "" ? everyModel(rows) : rankedModels(rows, query);
}

/** Every model of `rows` in the picker's order (nearest provider first, its models by name), the first 20. */
function everyModel(rows: readonly ProviderRows[]): readonly SourceItem<ModelSubject>[] {
	const items: SourceItem<ModelSubject>[] = [];
	// Sorted here, not through the picker's listing, which also folds every model's words for its search.
	for (const { provider, name, models } of rows.toReversed()) {
		for (const info of models.toSorted(byName)) {
			if (items.length === ITEMS_MAX) return items;
			// One whole score for all, each nudged below the one before it, so the group keeps this order.
			items.push(modelItem(provider, name, info, 1 - items.length / 1_000));
		}
	}
	return items;
}

/** The models of `rows` matching `query` (not blank), best first (see `matchingModels`). */
function rankedModels(rows: readonly ProviderRows[], query: string): readonly SourceItem<ModelSubject>[] {
	const items: SourceItem<ModelSubject>[] = [];
	for (const { provider, name, providerName, models } of rows) {
		for (const info of models) {
			const score = Math.max(
				rankLabel(query, info.name),
				rankLabel(query, info.model),
				rankLabel(query, `${name} ${info.name}`),
				rankLabel(query, `${providerName} ${info.name}`),
			);
			if (score >= MATCH_MIN) items.push(modelItem(provider, name, info, score));
		}
	}
	// Among equal matches the newest first ("Claude Opus 5.5" before "Claude Opus 4.5": the higher version, as numbers),
	// as a group shows only its first few and orders equal scores by label; then each item's score is nudged below the
	// one before it (by less than any two of `rankLabel`'s whole scores differ), so the group keeps this order.
	items.sort((a, b) => b.score - a.score || NEWEST_FIRST.compare(b.label, a.label));
	return items.slice(0, ITEMS_MAX).map((item, at) => ({ ...item, score: item.score - at / 1_000 }));
}

/** A model's item: labelled by its name, its provider's own name the hint, naming the provider's thing and the model. */
function modelItem(
	provider: ProviderRows["provider"],
	providerLabel: string,
	info: ProviderRows["models"][number],
	score: number,
): SourceItem<ModelSubject> {
	const subject = { provider, model: info.model };
	return { key: modelKey(subject), subject, label: info.name, hint: providerLabel, score };
}

/** Labels compared with their numbers as numbers ("4.10" after "4.9"): the newer model's name the greater. */
const NEWEST_FIRST = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * How a thinking level is labelled: `thinking <level>`, the same in every language, as the level is Durable's name and
 * the label is what the message says (`@thinking high`), which the model reads too; so no catalog text.
 */
const THINKING_LABEL = "thinking";

/** The thinking levels matching the query, in Durable's order among equal matches; in the composer's own place only. */
function ThinkingSource({ query, purpose, base, report }: SourceProps<ThinkingSubject>) {
	useEffect(() => {
		report({ query, items: purpose === "open" || !base ? [] : matchingLevels(query), done: true });
	}, [query, purpose, base, report]);
	return null;
}

/** The thinking levels matching `query` by their label, every one for a bare query; in Durable's order among ties. */
export function matchingLevels(query: string): readonly SourceItem<ThinkingSubject>[] {
	const items: SourceItem<ThinkingSubject>[] = [];
	for (const [at, level] of THINKING_LEVELS.entries()) {
		const label = `${THINKING_LABEL} ${level}`;
		// A bare query scores every label `rankLabel`'s 1: all listed.
		const score = rankLabel(query, label);
		// Ties keep Durable's order: the group orders by score, then by label, which would put `high` before `low`.
		if (score >= MATCH_MIN || query.trim() === "")
			items.push({ key: level, subject: { level }, label, score: score - at / 100 });
	}
	return items;
}
