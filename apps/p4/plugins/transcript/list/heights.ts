// The rows' measured heights, kept per conversation by the transcript's page facet (not module-level: a reload of the
// plugin drops them with its facet), so a conversation shown again lays out at once with what was measured. The 8
// conversations shown last are kept; showing a 9th drops the one shown least recently.

/** How many conversations' heights are kept. */
export const KEPT_CONVERSATIONS = 8;

/** Measured heights by row key, per conversation (see the file's head). */
export class KeptHeights {
	/** In the order shown, the latest last (a `Map` keeps insertion order). */
	readonly #conversations = new Map<string, Map<string, number>>();

	/** Conversation `id`'s heights, now the one shown last. */
	of(id: string): Map<string, number> {
		let heights = this.#conversations.get(id);
		if (heights === undefined) heights = new Map();
		else this.#conversations.delete(id);
		this.#conversations.set(id, heights);
		if (this.#conversations.size > KEPT_CONVERSATIONS) {
			this.#conversations.delete(this.#conversations.keys().next().value!);
		}
		return heights;
	}

	/** Whether conversation `id`'s heights are kept. */
	has(id: string): boolean {
		return this.#conversations.has(id);
	}
}
