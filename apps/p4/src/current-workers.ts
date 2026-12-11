// Which worker is each session's current one (`ServerRuntime.currentWorker`): the Chord incarnation of the worker whose
// link the route greeted last, until that link closes. A session runs one worker at a time, and the route greets a new
// worker's link only after the previous one closed, so the incarnation recorded is the one whose calls reach the server
// now. Chord's incarnation is an identity, not an order (a late report of a replaced worker carries its own): the
// sessions plugin's report fence compares a report's incarnation with this record (target §9, "A is served on the
// server"). A close of an older link (it may come after a newer link was greeted) clears nothing. Whether a session has
// a current worker is followed too (`ServerRuntime.followWorker`): the observers of that session only, told at each
// change, so a page can read a worker's objects only while it runs without ever starting it.

import { BACKGROUND_CONTEXT, type FollowAttach, type FollowObserver, type Link } from "@earendil-works/p4/v1";
import type { SessionId } from "./api/v1/shared/ids.ts";
import { ClosingLink } from "./closing-link.ts";

/** The current worker of each session with a greeted link: its incarnation, by session id. */
export class CurrentWorkers {
	readonly #current = new Map<SessionId, string>();
	/** The observers following whether a session has a current worker, by session; a session nobody follows has none. */
	readonly #observers = new Map<SessionId, Set<FollowObserver<unknown>>>();

	/** The incarnation of session `session`'s current worker (`undefined`: none, its link closed or never greeted). */
	of(session: SessionId): string | undefined {
		return this.#current.get(session);
	}

	/** Follows whether session `session` has a current worker: `true` from its link's greeting until that link closes. */
	follow(session: SessionId): FollowAttach<boolean> {
		return async (observer) => {
			let observers = this.#observers.get(session);
			if (observers === undefined) {
				observers = new Set();
				this.#observers.set(session, observers);
			}
			observers.add(observer);
			const followed = observers;
			return {
				value: this.#current.has(session),
				detach: () => {
					followed.delete(observer);
					if (followed.size === 0 && this.#observers.get(session) === followed) this.#observers.delete(session);
				},
			};
		};
	}

	/**
	 * Session `session`'s started worker's link `link`, followed: the route's `opened` records its incarnation as the
	 * current one, the link's close (told after the route's own listener) clears it if it still is.
	 */
	track(session: SessionId, link: Link): { readonly link: Link; readonly opened: (incarnation: string) => void } {
		let greeted: string | undefined;
		return {
			link: new ClosingLink(link, () => {
				if (greeted === undefined || this.#current.get(session) !== greeted) return;
				this.#current.delete(session);
				this.#tell(session, false);
			}),
			opened: (incarnation) => {
				greeted = incarnation;
				const was = this.#current.has(session);
				this.#current.set(session, incarnation);
				if (!was) this.#tell(session, true);
			},
		};
	}

	/** Tells the session's observers whether it has a current worker now. */
	#tell(session: SessionId, running: boolean): void {
		for (const observer of this.#observers.get(session) ?? []) {
			observer.advance({ kind: "value", value: running, ops: [["r", running]], retired: false }, BACKGROUND_CONTEXT);
		}
	}
}
