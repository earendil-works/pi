// The rows' measured heights, kept per conversation by the transcript's page facet (not module-level: a reload of the
// plugin drops them with its facet), so a conversation shown again lays out at once with what was measured. The 8
// conversations shown last are kept; showing a 9th drops the one shown least recently. A render reads (`of`) and changes
// nothing; its commit says the conversation shows (`shown`).

/** How many conversations' heights are kept. */
export const KEPT_CONVERSATIONS = 8;

/** Measured heights by row key, per conversation (see the file's head). */
export class KeptHeights {
	/** In the order shown, the latest last (a `Map` keeps insertion order). */
	readonly #conversations = new Map<string, Map<string, number>>();

	/** Conversation `id`'s heights: those kept, else new ones (kept once `shown`). Changes nothing. */
	of(id: string): Map<string, number> {
		return this.#conversations.get(id) ?? new Map();
	}

	/** Conversation `id` shows with `heights` (its `of`): kept, now the one shown last. */
	shown(id: string, heights: Map<string, number>): void {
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
