// Searching models: a model ranked by how well the query matches its name or its id, its provider's names narrowing by
// a word ("anth opus", "copilot sonnet"), on the mentions' one scale (`rankLabel`: "gpt5" finds "GPT-5", "sonet"
// "Claude Sonnet"). Of the matches only the good ones are kept (`goodMatches`): where any matches by a word, a prefix or a
// substring, letters merely in order are left out, so "opus" never lists every id holding an o, a p, a u and an s.
// Plain functions: every host imports them (the server, the model picker, the Settings part); the model picker orders
// on top of the same scores (`model-list.ts`).

import { type FoldedLabel, foldedLabel, rankLabel } from "@earendil-works/p4/v1/mentions";
import type { ModelInfo, ProviderRows } from "./contract.ts";

/** A model's labels as a search reads them, folded once: its name and its id. */
export type ModelLabels = { readonly name: FoldedLabel; readonly id: FoldedLabel };

/** `info`'s labels, folded. */
export function modelLabels(info: { readonly name: string; readonly model: string }): ModelLabels {
	return { name: foldedLabel(info.name), id: foldedLabel(info.model) };
}

/** The labels of a provider's names, its own and its pi-ai provider's (each once), folded. */
export function providerLabels(row: Pick<ProviderRows, "name" | "providerName">): readonly FoldedLabel[] {
	if (row.name === row.providerName) return [foldedLabel(row.name)];
	return [foldedLabel(row.name), foldedLabel(row.providerName)];
}

/** How well `query` matches a model (`rankLabel`'s scale, 0: not at all): by its name or id, its provider by a word. */
export function modelScore(query: string, model: ModelLabels, provider: readonly FoldedLabel[]): number {
	return rankLabel(query, [model.name, model.id], provider);
}

/**
 * The good ones of `scored` (scores of 0 left out): those matched by a word, a prefix or a substring (50 or more) once
 * any is; else those scoring at least half the best, so letters landing well keep out those strewn over a long id.
 */
export function goodMatches<T extends { readonly score: number }>(scored: readonly T[]): T[] {
	let best = 0;
	for (const { score } of scored) best = Math.max(best, score);
	const least = best >= WORD_MATCH ? WORD_MATCH : Math.max(1, Math.ceil(best / 2));
	return scored.filter(({ score }) => score >= least);
}

/** The least score of a match by a word, a prefix or a substring (`rankLabel`'s 50). */
const WORD_MATCH = 50;

/**
 * `rows` filtered by `query` (see the file's head), each provider's models the best first; a provider with no model
 * left is left out. No query: all. Chat models' rows and image or classifier models' alike.
 */
export function filtered<
	M extends { readonly name: string; readonly model: string },
	R extends Pick<ProviderRows, "name" | "providerName"> & { readonly models: readonly M[] },
>(rows: readonly R[], query: string | undefined): R[] {
	const typed = query?.trim() ?? "";
	if (typed === "") return [...rows];
	const scored = rows.flatMap((row, at) => {
		const provider = providerLabels(row);
		return row.models.map((info) => ({ at, info, score: modelScore(typed, modelLabels(info), provider) }));
	});
	const kept = rows.map((): M[] => []);
	for (const { at, info } of goodMatches(scored).sort(byScore)) kept[at]!.push(info);
	return rows.flatMap((row, at) => (kept[at]!.length === 0 ? [] : [{ ...row, models: kept[at]! }]));
}

/** The higher score first. */
function byScore(a: { readonly score: number }, b: { readonly score: number }): number {
	return b.score - a.score;
}

/**
 * One provider's `models` (its provider named `providerName`) as a search takes them: each model's labels folded once,
 * then `filter(query)` per query, the best first.
 */
export function modelSearch(
	models: readonly ModelInfo[],
	providerName: string,
): { readonly filter: (query: string) => readonly ModelInfo[] } {
	const provider = [foldedLabel(providerName)];
	const folded = models.map((info) => ({ info, labels: modelLabels(info) }));
	return {
		filter: (query) => {
			if (query.trim() === "") return models;
			const scored = folded.map(({ info, labels }) => ({ info, score: modelScore(query, labels, provider) }));
			return goodMatches(scored)
				.sort(byScore)
				.map(({ info }) => info);
		},
	};
}
