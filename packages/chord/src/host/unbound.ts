// The unbound index (dependency model §1, §4): the requests a host decided cannot bind yet, by the name they wait for.
// Before the host's first publication every hold arriving on its links, and a request made here while `load` runs the
// setups (before `load` this host's own requests throw), waits here (`unpublished`); after it, those its check left
// unbound (`not_served`, `version`): a reference made here, a hold that arrived over a link and was refused for a name.
// A publication wakes the requests of the names it serves (`load`'s every one, a reload's those of its names); a
// request leaves when it ends (released, settled, given up, its link or origin closed, revoked) or binds. A request
// waiting with a cause (after the publication) is on the host's `UnboundClock` while it is indexed: reported after 5 s.

import type { ChordError, FailureCause, Principal } from "../data/index.ts";
import type { UnboundClock } from "./unbound-clock.ts";

/** A request in the index: a reference made here or a hold that arrived over a link. */
export interface UnboundRequest {
	/** Whom it acts for: revocation ends the requests of a revoked principal. */
	readonly principal: Principal | undefined;
	/** The name it waits for became usable (or the host published): it runs its check again, leaving the index first. */
	wake(): void;
	/** It is revoked, or its host closes: it ends with `error` (a hold sends `gone`), leaving the index. */
	end(error: ChordError): void;
	/**
	 * Its wake by a reload's publication threw (a fault in Chord), maybe after it took an object: out of the index, it
	 * would wait for no one, so it lets go of that object and ends with `error` (a hold sends `gone` once).
	 */
	wakeFailed(error: ChordError): void;
}

/** A request a reload's publication took out of the index, with the name it waited for. */
export type TakenRequest = { readonly name: string; readonly request: UnboundRequest };

/** A host's unbound requests by name. */
export class UnboundIndex {
	readonly #byName = new Map<string, Set<UnboundRequest>>();
	readonly #clock: UnboundClock;

	constructor(clock: UnboundClock) {
		this.#clock = clock;
	}

	/**
	 * Indexes `request` under `name` (once; again after a wake), waiting for the publication (no `cause`) or for a
	 * provider that fits (`cause`, on the clock).
	 */
	add(name: string, request: UnboundRequest, cause: FailureCause | undefined): void {
		let requests = this.#byName.get(name);
		if (requests === undefined) {
			requests = new Set();
			this.#byName.set(name, requests);
		}
		requests.add(request);
		if (cause !== undefined) this.#clock.start(request, name, cause.error);
	}

	/** `request` ended or binds: it leaves the index. */
	delete(name: string, request: UnboundRequest): void {
		const requests = this.#byName.get(name);
		if (requests === undefined || !requests.delete(request)) return;
		this.#clock.stop(request);
		if (requests.size === 0) this.#byName.delete(name);
	}

	/** The names requests wait for, sorted. */
	names(): string[] {
		return [...this.#byName.keys()].sort();
	}

	/** The host's publication: every request indexed (by any name) runs its check again, out of the index first. */
	wakeAll(): void {
		const all = [...this.#byName.values()].flatMap((requests) => [...requests]);
		this.#byName.clear();
		for (const request of all) this.#clock.stop(request);
		for (const request of all) request.wake();
	}

	/**
	 * A reload's publication: the requests indexed under `names` (the types and registries it serves) leave the index,
	 * each with the name it waited for; the others stay (carry-over "Publications wake per name"). The reload wakes
	 * each (`wakeTaken`: they run their check again), one by one, so a throw in one leaves the others woken. A request
	 * indexed again meanwhile waits for another publication.
	 */
	take(names: Iterable<string>): TakenRequest[] {
		const taken: TakenRequest[] = [];
		for (const name of names) {
			const requests = this.#byName.get(name);
			if (requests === undefined) continue;
			this.#byName.delete(name);
			for (const request of requests) taken.push({ name, request });
		}
		return taken;
	}

	/**
	 * Wakes `request`, which `take` took out: its wait leaves the clock first (so it never stops a wait the request's
	 * check indexes again), then it runs its check again.
	 */
	wakeTaken(request: UnboundRequest): void {
		this.#clock.stop(request);
		request.wake();
	}

	/**
	 * Ends `request`, which `take` took out and whose wake threw, with `error` (`wakeFailed`). Its wait leaves the
	 * clock whatever happened before (a stop that threw): its own end finds it out of the index and stops nothing, and
	 * an ended request is never reported `unbound_long`.
	 */
	endTaken(request: UnboundRequest, error: ChordError): void {
		try {
			request.wakeFailed(error);
		} finally {
			this.#clock.stop(request);
		}
	}

	/** Every indexed request acting for a principal `revoked` names ends with `error`. */
	revoke(revoked: (principal: Principal) => boolean, error: ChordError): void {
		for (const requests of [...this.#byName.values()]) {
			for (const request of [...requests]) {
				if (request.principal !== undefined && revoked(request.principal)) request.end(error);
			}
		}
	}

	/** The host closed: every indexed request ends with `error`. */
	close(error: ChordError): void {
		const all = [...this.#byName.values()].flatMap((requests) => [...requests]);
		this.#byName.clear();
		for (const request of all) this.#clock.stop(request);
		for (const request of all) request.end(error);
	}
}
