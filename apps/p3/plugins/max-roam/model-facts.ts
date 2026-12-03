// What the composer's pickers and figures need of a session's model (actions.tsx): the models it may use as the
// picker lists them, its choice as a picker value, the name to show, the thinking levels on offer and the context
// window. Plain TypeScript, so tests import it.

import type { ModelChoice } from "@earendil-works/p3/v1";
import { type LoginModels, loginOfProvider, type ModelInfo } from "../providers/contract.ts";
import type { ListedModel } from "./model-list.ts";

type ThinkingLevel = ModelChoice["thinking"];

/** p3's thinking levels, in the sessions contract's order. */
const THINKING_LEVELS: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** The separator in a picker value: a login's thing id holds no NUL. */
const SEP = "\u0000";

/** A model the picker may choose: its login and its info. */
export type Entry = { readonly login: string; readonly providerName: string; readonly model: ModelInfo };

/** What the pickers and figures need of the session's models and choice. */
export type ModelFacts = {
	/** The lists are not here yet: skeletons. */
	readonly loading: boolean;
	/** The session's choice; `null`/`undefined`: the agent's default. */
	readonly chosen: ModelChoice | null | undefined;
	readonly value: string | null;
	readonly name: string | undefined;
	readonly thinkingLevels: readonly ThinkingLevel[];
	readonly thinkingLevel: ThinkingLevel | undefined;
	/** The window of the model that answers (the chosen one, else the one that answered last). */
	readonly contextWindow: number | null | undefined;
	/** The provider of the model that answers, as for `contextWindow`; the picker lists it first. */
	readonly provider: string | undefined;
	readonly listed: readonly ListedModel[];
	readonly byId: ReadonlyMap<string, Entry>;
};

/**
 * The facts of `session`'s model: `models` is `SessionModels`' list, `chosen` the session's choice, `actual` the
 * provider and model of the last answer (the worker names a login's provider `<provider>~<login>`).
 */
export function modelFacts(
	models: readonly LoginModels[] | undefined,
	chosen: ModelChoice | null | undefined,
	actual: { readonly provider: string; readonly model: string } | undefined,
): ModelFacts {
	const byId = new Map<string, Entry>();
	const listed: ListedModel[] = [];
	for (const login of models ?? []) {
		for (const model of login.models) {
			const id = `${login.login}${SEP}${model.id}`;
			byId.set(id, { login: login.login, providerName: login.providerName, model });
			listed.push({ id, provider: login.providerName, name: model.name, model: model.id });
		}
	}
	const chosenEntry = chosen == null ? undefined : byId.get(`${chosen.login}${SEP}${chosen.model}`);
	const actualLogin = actual === undefined ? undefined : loginOfProvider(actual.provider)?.login;
	const actualEntry =
		actual === undefined || actualLogin === undefined ? undefined : byId.get(`${actualLogin}${SEP}${actual.model}`);
	const entry = chosenEntry ?? actualEntry;
	return {
		loading: models === undefined,
		chosen,
		value: chosenEntry === undefined || chosen == null ? null : `${chosen.login}${SEP}${chosen.model}`,
		name: entry?.model.name ?? (chosen == null ? actual?.model : chosen.model),
		thinkingLevels: entry === undefined || entry.model.reasoning ? THINKING_LEVELS : [],
		thinkingLevel: chosen?.thinking,
		contextWindow: entry?.model.contextWindow ?? (models === undefined ? undefined : null),
		provider: entry?.providerName,
		listed,
		byId,
	};
}
