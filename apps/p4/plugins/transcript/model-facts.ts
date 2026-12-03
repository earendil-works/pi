// What the composer's pickers need of a session's model (`model-pickers.tsx`; Ramiz's f7dcfe8c3 in p3's max-roam,
// `model-facts.ts`, without the figures' context window): the models the session's agent may use as the picker lists
// them, the choice as a picker value, the name to show and the thinking levels on offer. Plain TypeScript, so tests
// import it.

import type { ModelChoice } from "@earendil-works/p4/v1";
import type { ModelInfo, ProviderRows } from "../providers/contract.ts";
import type { ListedModel } from "./model-list.ts";

type ThinkingLevel = ModelChoice["thinking"];

/** The thinking levels, in the agent thing's order. */
const THINKING_LEVELS: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** The separator in a picker value: a model provider's thing id holds no NUL. */
const SEP = "\u0000";

/** A model the picker may choose: its model provider (the thing's id), the provider's name, and its info. */
export type Entry = { readonly provider: string; readonly providerName: string; readonly model: ModelInfo };

/** What the pickers need of the session's models and choice. */
export type ModelFacts = {
	/** The lists are not here yet: skeletons. */
	readonly loading: boolean;
	readonly value: string | null;
	readonly name: string | undefined;
	readonly thinkingLevels: readonly ThinkingLevel[];
	readonly thinkingLevel: ThinkingLevel | undefined;
	/** The provider of the chosen model; the picker lists it first. */
	readonly provider: string | undefined;
	readonly listed: readonly ListedModel[];
	readonly byId: ReadonlyMap<string, Entry>;
};

/**
 * The facts of a session's model: `models` is `useSessionModels`' list (`undefined` while it loads), `chosen` the
 * choice shown (`null`: the agent's default).
 */
export function modelFacts(models: readonly ProviderRows[] | undefined, chosen: ModelChoice | null): ModelFacts {
	const byId = new Map<string, Entry>();
	const listed: ListedModel[] = [];
	for (const row of models ?? []) {
		for (const model of row.models) {
			const id = `${row.id}${SEP}${model.id}`;
			byId.set(id, { provider: row.id, providerName: row.providerName, model });
			listed.push({ id, provider: row.providerName, name: model.name, model: model.id });
		}
	}
	const entry = chosen === null ? undefined : byId.get(`${chosen.provider}${SEP}${chosen.model}`);
	return {
		loading: models === undefined,
		value: entry === undefined || chosen === null ? null : `${chosen.provider}${SEP}${chosen.model}`,
		name: entry?.model.name ?? chosen?.model,
		thinkingLevels: entry === undefined || entry.model.reasoning ? THINKING_LEVELS : [],
		thinkingLevel: chosen?.thinking,
		provider: entry?.providerName,
		listed,
		byId,
	};
}
