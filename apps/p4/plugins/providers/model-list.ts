// The model picker's list: the models grouped by model provider, or ranked by how well each matches while searching.
// A group is headed by its provider's own name (its row's `name`: "Personal Radius" and "Radius" apart, though both
// are Radius). The labels and the scores are the server's `SessionModels.list` rule (`search.ts`), folded once per
// change of the rows. Plain TypeScript, so tests import it.

import type { FoldedLabel } from "@earendil-works/p4/v1/mentions";
import type { ModelInfo, ProviderId, ProviderRows } from "./contract.ts";
import { goodMatches, type ModelLabels, modelLabels, modelScore, providerLabels } from "./search.ts";

/**
 * A model the picker lists: its model provider (the thing), the provider's name as people know it (`providerLabel`, its
 * row's `name`), the model, its labels as `search.ts` folds them, and `key`, the provider and the model's id (its React
 * key: two providers may offer one model id). One object for as long as the model's row (the
 * list keeps an unchanged model's) and its provider's name stay (`listedProviders`' `before`), so a memoized row
 * renders only for its own change.
 */
export type ListedModel = {
	readonly key: string;
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly info: ModelInfo;
	readonly labels: ModelLabels;
};

/**
 * One model provider's models as the picker lists them, by name, headed by its name as people know it
 * (`providerLabel`), with its names' folded labels (its own and its pi-ai provider's).
 */
export type ModelGroup = {
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly providerLabels: readonly FoldedLabel[];
	readonly models: readonly ListedModel[];
};

/**
 * The providers of `rows` (nearest last, as the hooks answer them) as the picker lists them, in the rows' order: each
 * model's and provider's labels folded once per change of the rows, never per keystroke; a provider offering no model
 * left out. A model listed in `before` (the listing of the rows before) with the same provider name and the same row
 * (the provider's list keeps an unchanged model's row) keeps its object there.
 */
export function listedProviders(
	rows: readonly ProviderRows[],
	before: readonly ModelGroup[] = NO_GROUPS,
): readonly ModelGroup[] {
	const kept = new Map<string, ListedModel>();
	for (const group of before) for (const listed of group.models) kept.set(listed.key, listed);
	const groups: ModelGroup[] = [];
	for (const row of rows) {
		if (row.models.length === 0) continue;
		const { provider, name: providerLabel } = row;
		const models = row.models
			.slice()
			.sort(byName)
			.map((info): ListedModel => {
				// A provider id holds no line break: the key names one provider's one model.
				const key = `${provider}\n${info.model}`;
				const last = kept.get(key);
				if (last !== undefined && last.providerLabel === providerLabel && last.info === info) return last;
				return { key, provider, providerLabel, info, labels: modelLabels(info) };
			});
		groups.push({ provider, providerLabel, providerLabels: providerLabels(row), models });
	}
	return groups;
}

/** No listing before: every model listed anew. */
const NO_GROUPS: readonly ModelGroup[] = [];

/** By name, the model's id breaking ties. */
export function byName(a: ModelInfo, b: ModelInfo): number {
	return a.name.localeCompare(b.name) || a.model.localeCompare(b.model);
}

/**
 * The groups before anything is typed, in the list's order: the provider in use first, then by when one of their models
 * was last chosen (the most recent first), then those never chosen here nearest first (`listed` comes nearest last).
 */
export function groupedModels(
	listed: readonly ModelGroup[],
	recent: ReadonlyMap<ProviderId, number>,
	current: ProviderId | undefined,
): readonly ModelGroup[] {
	const used = (group: ModelGroup): number =>
		group.provider === current ? Number.POSITIVE_INFINITY : (recent.get(group.provider) ?? Number.NEGATIVE_INFINITY);
	// Nearest first, then a stable sort by use keeps that order among the unused.
	return listed
		.slice()
		.reverse()
		.sort((a, b) => {
			const [x, y] = [used(a), used(b)];
			return x === y ? 0 : y > x ? 1 : -1;
		});
}

/**
 * The models of `groups` that match `query` (`search.ts`: by name or id, the provider by a word; only the good matches
 * kept), best first: by score; then the shorter name, more of it matched ("Claude Opus 4.5" before "Claude Opus 4.5
 * (20251101)"); then the groups' order (the provider in use and the recent ones first); then the newest name first
 * ("Claude Opus 4.7" before "Claude Opus 4.5").
 */
export function rankedModels(groups: readonly ModelGroup[], query: string): readonly ListedModel[] {
	const found: { readonly model: ListedModel; readonly score: number; readonly group: number }[] = [];
	for (const [group, { models, providerLabels }] of groups.entries()) {
		for (const model of models) found.push({ model, score: modelScore(query, model.labels, providerLabels), group });
	}
	return goodMatches(found)
		.sort(
			(a, b) =>
				b.score - a.score ||
				a.model.info.name.length - b.model.info.name.length ||
				a.group - b.group ||
				newestFirst(a.model.info.name, b.model.info.name),
		)
		.map(({ model }) => model);
}

/**
 * Orders two model names the newest first: at the first piece where they differ, the higher number first ("Claude Opus
 * 4.7" before "Claude Opus 4.5", "4.10" before "4.9"), else by name ("GPT Five" before "GPT Mini"); of a name and one
 * going on after it, a longer version first ("5.5" before "5"), else the shorter ("4.5" before "4.5 (20251101)").
 */
export function newestFirst(a: string, b: string): number {
	const x = a.toLowerCase().match(PIECE) ?? [];
	const y = b.toLowerCase().match(PIECE) ?? [];
	for (let at = 0; at < x.length && at < y.length; at++) {
		const [p, q] = [x[at]!, y[at]!];
		if (p === q) continue;
		if (DIGITS.test(p) && DIGITS.test(q)) return Number(q) - Number(p) || p.localeCompare(q);
		return p.localeCompare(q);
	}
	if (x.length === y.length) return 0;
	const [shorter, longer] = x.length < y.length ? [x, y] : [y, x];
	const longerFirst = longer[shorter.length]!.startsWith(".") ? -1 : 1;
	return longer === x ? longerFirst : -longerFirst;
}

/** A name's pieces: runs of digits and runs of the rest. */
const PIECE = /\d+|\D+/g;

/** A run of digits. */
const DIGITS = /^\d+$/;
