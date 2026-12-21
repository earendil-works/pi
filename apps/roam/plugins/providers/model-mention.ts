// The mention types of a model choice (target §6 and §18, "Mentions"): a model and a thinking level. Data only, shared
// by the page side and the worker side.

import { obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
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
