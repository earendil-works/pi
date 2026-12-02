// Which worker is each session's current one (`ServerRuntime.currentWorker`): the Chord incarnation of the worker whose
// link the route greeted last, until that link closes. A session runs one worker at a time, and the route greets a new
// worker's link only after the previous one closed, so the incarnation recorded is the one whose calls reach the server
// now. Chord's incarnation is an identity, not an order (a late report of a replaced worker carries its own): the
// sessions plugin's report fence compares a report's incarnation with this record (target §9, "A is served on the
// server"). A close of an older link (it may come after a newer link was greeted) clears nothing.

import type { Link } from "@earendil-works/p4/v1";
import { ClosingLink } from "./closing-link.ts";

/** The current worker of each session with a greeted link: its incarnation, by session id. */
export class CurrentWorkers {
	readonly #current = new Map<string, string>();

	/** The incarnation of session `session`'s current worker (`undefined`: none, its link closed or never greeted). */
	of(session: string): string | undefined {
		return this.#current.get(session);
	}

	/** Session `session`'s worker of incarnation `incarnation` was greeted: it is the current one. */
	opened(session: string, incarnation: string): void {
		this.#current.set(session, incarnation);
	}

	/** The link of session `session`'s worker of incarnation `incarnation` closed: no current worker, if it was it. */
	closed(session: string, incarnation: string): void {
		if (this.#current.get(session) === incarnation) this.#current.delete(session);
	}

	/**
	 * Session `session`'s started worker's link `link`, followed: the route's `opened` records its incarnation as the
	 * current one, the link's close (told after the route's own listener) clears it.
	 */
	track(session: string, link: Link): { readonly link: Link; readonly opened: (incarnation: string) => void } {
		let greeted: string | undefined;
		return {
			link: new ClosingLink(link, () => {
				if (greeted !== undefined) this.closed(session, greeted);
			}),
			opened: (incarnation) => {
				greeted = incarnation;
				this.opened(session, incarnation);
			},
		};
	}
}
