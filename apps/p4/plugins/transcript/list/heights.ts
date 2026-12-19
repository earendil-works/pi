// The rows' measured heights per conversation, so a conversation shown again lays out at once.
// Kept by the transcript's page facet, not module-level: a reload of the plugin drops them with its facet. The 8
// conversations shown last are kept. A render reads (`of`) and changes nothing; its commit says it shows (`shown`).

/** How many conversations' heights are kept. */
export const KEPT_CONVERSATIONS = 8;

/** Only the last column's measurements are kept. Two views at different widths use separate maps. */
export type ConversationHeights = { current?: { readonly width: number; readonly rows: Map<string, number> } };

/** Measured heights by row key, per conversation (see the file's head). */
export class KeptHeights {
	/** In the order shown, the latest last (a `Map` keeps insertion order). */
	readonly #conversations = new Map<string, ConversationHeights>();

	/** Conversation `id`'s heights: those kept, else new ones (kept once `shown`). Changes nothing. */
	of(id: string): ConversationHeights {
		return this.#conversations.get(id) ?? {};
	}

	/** Conversation `id` shows with `heights` (its `of`): kept, now the one shown last. */
	shown(id: string, heights: ConversationHeights): void {
		this.#conversations.delete(id);
		this.#conversations.set(id, heights);
		if (this.#conversations.size > KEPT_CONVERSATIONS) {
			this.#conversations.delete(this.#conversations.keys().next().value!);
		}
	}

	/** Whether conversation `id`'s heights are kept. */
	has(id: string): boolean {
		return this.#conversations.has(id);
	}
}
