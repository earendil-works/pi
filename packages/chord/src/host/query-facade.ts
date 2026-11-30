// A facade's named queries across its sources' instances (decision "A facade re-exposes a reference's named queries",
// D115): what the attempt of an object that re-exposes references' `queries` members follows of them, so that only its
// members whose source moved or stopped serving are told to its holders, each once per change of its source (one
// follow per re-exposed member, not per reader). When the attempt ends its follows end and its holders learn that its
// re-exposed members stopped serving (`gone`): their readers keep their last values until the successor's members are
// told (`moved`, or another instance of the facade). A change a successor not yet live passes on finds its readers'
// path not bound: they wait (D125).

import type { MembersChange, QueriesChange, QueriesImplementation, QueryFollower } from "./named-query.ts";
import type { Binding } from "./reference.ts";

/** What a facade's attempt follows of the references it re-exposes named queries through, and its re-exposed members. */
export class QueryFacade {
	/** Its re-exposed `queries` members: what stops serving at its end. */
	readonly members: ReadonlySet<string>;
	readonly #forwarders: readonly QueryForwarder[];

	constructor(members: ReadonlySet<string>, forwarders: readonly QueryForwarder[]) {
		this.members = members;
		this.#forwarders = forwarders;
	}

	/**
	 * The facade of an attempt whose checked `queries` members are `queries`, its changes told through `tell` (`undefined`
	 * when it re-exposes none): one forwarder per re-exposed member, following its reference from now on.
	 */
	static of(
		queries: ReadonlyMap<string, QueriesImplementation>,
		tell: (change: MembersChange) => void,
	): QueryFacade | undefined {
		const forwarders: QueryForwarder[] = [];
		for (const [member, implementation] of queries) {
			if (implementation.kind !== "reexposed") continue;
			const forwarder = new QueryForwarder(implementation.binding, implementation.member, member, tell);
			implementation.binding.followQueries(forwarder);
			forwarders.push(forwarder);
		}
		if (forwarders.length === 0) return undefined;
		return new QueryFacade(new Set(forwarders.map((forwarder) => forwarder.member)), forwarders);
	}

	/** Its attempt ended: it follows its sources no more. */
	stop(): void {
		for (const forwarder of this.#forwarders) forwarder.binding.unfollowQueries(forwarder);
	}
}

/**
 * What a facade follows for one of its re-exposed members: its reference's changes of the source member it re-exposes,
 * told as changes of the facade's member.
 */
class QueryForwarder implements QueryFollower {
	readonly binding: Binding;
	readonly member: string;
	readonly #source: string;
	readonly #tell: (change: MembersChange) => void;
	/** The two changes it tells, made once (a change of its member is told without a new object). */
	readonly #moved: MembersChange;
	readonly #gone: MembersChange;

	constructor(binding: Binding, source: string, member: string, tell: (change: MembersChange) => void) {
		this.binding = binding;
		this.#source = source;
		this.member = member;
		this.#tell = tell;
		const members = new Set([member]);
		this.#moved = { kind: "moved", members };
		this.#gone = { kind: "gone", members };
	}

	queriesChanged(change: QueriesChange): void {
		if (change.kind === "instance") this.#tell(this.#moved);
		else if (change.members.has(this.#source)) this.#tell(change.kind === "gone" ? this.#gone : this.#moved);
	}
}
