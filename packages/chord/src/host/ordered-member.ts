// A reference's ordered member (ERNDL-1317): `ref.rows`, what `self.list(name, ref.rows, { first })` reads. It
// resolves, through the reference's binding, to the ordered source of the instance its object serves now (D125's
// states: the source, a gap while nothing is bound or live yet, a failure), and a list reading it follows the
// reference's instances (a provider's restart is another instance: the list reads its successor's source from the end
// it kept). What a list was given is `GivenOrdered`, a reader's `Given` with no arguments.

import type { OrderedData } from "../contracts/internal.ts";
import type { JsonValue } from "../json.ts";
import type { DeriveSource } from "../state/internal.ts";
import type { QueriesChange, QueryFollower, Unserved } from "./named-query.ts";
import type { OrderedSource } from "./ordered-source.ts";
import { type Given, type GivenFollower, IN_GAP, type Opened, type Targeted } from "./query-reader.ts";
import type { Binding } from "./reference.ts";

/** Where resolving an ordered member's path stands (D125): the instance's source, or why there is none, by state. */
export type ResolvedOrdered = { readonly kind: "source"; readonly source: OrderedSource } | Unserved;

/** An ordered member of a reference: the source of its object's serving instance, and its declaration. */
export class ReferenceOrdered {
	/** Type only (`OrderedRows<T>`): its rows. */
	declare readonly "~rows": JsonValue[] | undefined;
	readonly #binding: Binding;
	/** Its name in the reference's contract. */
	readonly member: string;
	/** Its declaration, as the reference's contract (its version) has it: the order its lists keep. */
	readonly data: OrderedData;

	constructor(binding: Binding, member: string, data: OrderedData) {
		this.#binding = binding;
		this.member = member;
		this.data = data;
	}

	/** The member in errors and reports. */
	get label(): string {
		return `${this.#binding.label}: ordered "${this.member}"`;
	}

	/** Its provider in a list's kept end: the reference's object. */
	get provider(): string {
		return this.#binding.label;
	}

	/** Where its path stands (`ResolvedOrdered`). */
	resolve(): ResolvedOrdered {
		return this.#binding.resolveOrdered(this.member);
	}

	/** Tells `follower` of its reference's instances from now on, until `unfollow`. */
	follow(follower: QueryFollower): void {
		this.#binding.followQueries(follower);
	}

	unfollow(follower: QueryFollower): void {
		this.#binding.unfollowQueries(follower);
	}
}

/**
 * A reference's ordered member as a list was given it: what it reads is the source its path resolves to, and another
 * instance of its object moves it.
 */
export class GivenOrdered implements Given<OrderedSource>, QueryFollower {
	readonly member: ReferenceOrdered;
	/** Its reader, while it follows (it is its own follower of the reference: no closure per reader). */
	#follower: GivenFollower | undefined;

	constructor(member: ReferenceOrdered) {
		this.member = member;
	}

	/** It has no arguments. */
	get argumentsSource(): DeriveSource | undefined {
		return undefined;
	}

	/** The source it reads, or (a path not bound yet or failed: its resolution's state, D125) a wait on it. */
	opening(): { readonly kind: "target"; readonly target: OrderedSource } | Opened {
		const resolved = this.member.resolve();
		return resolved.kind === "source"
			? { kind: "target", target: resolved.source }
			: { kind: "waiting", error: resolved.error };
	}

	/** The source it reads now; a gap while the path is not bound yet; a failure of the path. */
	now(): Targeted<OrderedSource> {
		const resolved = this.member.resolve();
		if (resolved.kind === "source") return { kind: "target", target: resolved.source };
		return resolved.kind === "loading" ? IN_GAP : resolved;
	}

	argumentsPending(): boolean {
		return false;
	}

	follow(follower: GivenFollower): void {
		this.#follower = follower;
		this.member.follow(this);
	}

	/** No arguments to follow. */
	demand(): void {}

	undemand(): void {}

	release(): void {
		this.member.unfollow(this);
		this.#follower = undefined;
	}

	/** Its reference's object has another live instance: its reader reads that one's source. */
	queriesChanged(change: QueriesChange): void {
		if (change.kind === "instance") this.#follower?.moved();
	}
}
