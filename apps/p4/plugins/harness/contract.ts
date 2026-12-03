// The harness plugin's shared names (target §9; promised by `/v1`): how a conversation is named outside Durable, where
// one works and which model it runs, as the agent thing, the sessions plugin and the harness exchange them. Data only;
// browser-safe (Durable's types only, nothing of Durable loads).

import { obj, oneOf, type Static, str } from "@earendil-works/p4/v1";
import type { ConversationId } from "@earendil-works/pi-durable";

/** Durable's `ConversationId` as decimal text: a conversation's one spelling outside Durable (as on main). */
export const ConversationKey = str({ max: 20, pattern: "^[1-9][0-9]*$" });

/** A conversation's key (see `ConversationKey`). */
export type ConversationKey = Static<typeof ConversationKey>;

/** The key of Durable's conversation `id`. */
export function conversationKey(id: ConversationId): ConversationKey {
	return String(id);
}

/** Durable's conversation id of `key` (a key is the decimal text of an id: `ConversationKey`). */
export function conversationId(key: ConversationKey): ConversationId {
	// Durable's ids are numbers branded by Durable; a key spells one.
	return Number(key) as ConversationId;
}

/** The session's main conversation: Durable's root (`ROOT_CONVERSATION_ID`, always 1). */
export const MAIN_CONVERSATION: ConversationKey = "1";

/**
 * Where a conversation works: a machine (its thing's id) and a full folder path on it (POSIX: starting with `/`), so
 * every writer (a move, a session's input, session defaults) gets the rule from the schema's check at the wire.
 */
export const Location = obj({ machine: str({ min: 1, max: 200 }), folder: str({ min: 1, max: 4096, pattern: "^/" }) });

/** Where a conversation works (see `Location`). */
export type Location = Static<typeof Location>;

/** The thinking levels, in order (Durable's): what a picker offers. */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** How hard the model thinks (Durable's levels). */
export const ThinkingLevel = oneOf(...THINKING_LEVELS);

/**
 * A model choice: the model provider (its thing's id: a provider is registered under it), the model's id there, and
 * the thinking level.
 */
export const ModelChoice = obj({ provider: str({ max: 200 }), model: str({ max: 200 }), thinking: ThinkingLevel });

/** A model choice (see `ModelChoice`). */
export type ModelChoice = Static<typeof ModelChoice>;
