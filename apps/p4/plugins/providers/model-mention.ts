// The mention types of a model choice (target §6 and §18, "Mentions"): a model, by its model provider (the thing) and
// its id there, and a thinking level. A message names them ("switch to @Claude Opus 4.5 with @thinking high") and the
// agent reads the ids a `ModelChoice` takes (the sessions plugin's `pi__sessions__session__edit` takes them). Shared by the page side
// (`model-mention-web.ts`: the `@` sources over the session's models and the levels) and the worker side
// (`model-expansion.ts`: what the model reads). Data only.

import { obj, type Static, str } from "@earendil-works/p4/v1";
import { ThinkingLevel } from "@earendil-works/p4/v1/harness";
import { defineMentionType } from "@earendil-works/p4/v1/mentions";
import type { ModelId, ProviderId } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

/**
 * What a model mention names: a model provider (its thing's id) and a model's id there, as a `ModelChoice` names them.
 * Wire input and stored data: the worker checks it before reading it.
 */
export const ModelSubject = obj({
	provider: str<ProviderId>({ min: 1, max: 200 }),
	model: str<ModelId>({ min: 1, max: 200 }),
});

/** What a model mention names (see `ModelSubject`). */
export type ModelSubject = Static<typeof ModelSubject>;

/** A model the session's agents may use: the `@` completion of model names. */
export const ModelMention = defineMentionType(providersPlugin.id("model"), ModelSubject);

/** What a thinking level's mention names: the level, as a `ModelChoice` names it. */
export const ThinkingSubject = obj({ level: ThinkingLevel });

/** What a thinking level's mention names (see `ThinkingSubject`). */
export type ThinkingSubject = Static<typeof ThinkingSubject>;

/** A thinking level: the `@` completion of the levels. */
export const ThinkingMention = defineMentionType(providersPlugin.id("thinking"), ThinkingSubject);
