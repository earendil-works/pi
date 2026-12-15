// The rows' measured heights per conversation, so a conversation shown again lays out at once.
// Kept by the transcript's page facet, not module-level: a reload of the plugin drops them with its facet. The 8
// conversations shown last are kept. A render reads (`of`) and changes nothing; its commit says it shows (`shown`).
// Each height keeps the rows' width it was measured at: at another width the row's text wraps anew, which the end's held
// room follows (`virtual-list.tsx`).

/** How many conversations' heights are kept. */
export const KEPT_CONVERSATIONS = 8;

/** A row's measured height and the rows' width it was measured at. */
export type Measured = { readonly height: number; readonly width: number };

/** Measured heights by row key, per conversation (see the file's head). */
export class KeptHeights {
	/** In the order shown, the latest last (a `Map` keeps insertion order). */
	readonly #conversations = new Map<string, Map<string, Measured>>();

	/** Conversation `id`'s heights: those kept, else new ones (kept once `shown`). Changes nothing. */
	of(id: string): Map<string, Measured> {
		return this.#conversations.get(id) ?? new Map();
	}

	/** Conversation `id` shows with `heights` (its `of`): kept, now the one shown last. */
	shown(id: string, heights: Map<string, Measured>): void {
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
