// Routes (§3): how a host reaches hosts of one kind. `authorize` admits each hold routed over the route; `resolve`
// makes the link of one address, at most once at a time. No timer (slice 10 R2): an address resolves for a new hold,
// on `RouteHandle.retry`, or once after its link dropped while held; a rejected `resolve` (or a link closed before its
// handshake) fails its holders `failed { waiting }` until then, and a suspended address resolves nothing while held:
// a `resolve` that completes while the address is still suspended (or once the host closes) serves nobody, its link
// refused (`refused` told before the close), its rejection no failure; one that ran under a suspension lifted since
// takes its link, or resolves again after a rejection, only if a holder wants the address, else serves nobody either
// (D120, D131).
// Each `resolve` is a `chord.resolve` root span linked to the hold that started it (slice 9). A route with an
// admission (slice 14 §2.3, `route-admission.ts`) resolves an address only for holds its decisions allow.

import type { TelemetrySpan } from "@earendil-works/pi-telemetry";
import { type Context, withTelemetry } from "../context/index.ts";
import type { Address, HostKind, KindShape } from "../contracts/index.ts";
import { kindParams, type ParamsData } from "../contracts/internal.ts";
import { ChordError, forbidden, type Principal } from "../data/index.ts";
import { asChordError, checkAddress, invalid, keptError } from "../data/internal.ts";
import type { Codec, Link, PartLimits } from "../link/index.ts";
import { type HostLink, Path, type PathEvent, type Upstream } from "../remote/internal.ts";
import { capped, OpenSpan, spanFailed, spanMessage, untraced } from "../telemetry.ts";
import type { Watchable } from "../watch.ts";
import type { Admission, AdmitSelf } from "./admission.ts";
import type { AnyHost } from "./host.ts";
import { RouteAdmission } from "./route-admission.ts";

/** What `host.route` takes for a kind. */
export type RouteOptions<P extends Principal, K extends KindShape> = {
	/** Whether `principal` may reach `address`; runs for every hold routed over the route, before anything starts. */
	authorize(principal: P, address: Address<K>): boolean;
	/**
	 * The link to `address`: `principal` is who the host at the other end is, `trusted` skips the message check on it,
	 * `limits` bound its parts (as `accept`'s). `context` is the route's, aborted when this host closes. Runs at most
	 * once at a time per address. `opened` is called once, when the link's handshake completed, with the incarnation of
	 * the host at the other end (its calls' `ctx.incarnation`): before anything else that host sent is handled and
	 * before this host sends on the link, so whoever resolves knows which run of the host its link reaches before that
	 * host's first call runs; never for a link that closes before its handshake. It must not throw. `refused` is called
	 * when the route does not take the link, right before it closes it: the address is still suspended when this
	 * resolve completes (`RouteHandle.suspend`, not lifted since), or it was suspended while this resolve ran and nobody
	 * holds it now, or this host is closing; never for a link it takes.
	 * It must not throw, and neither may the link's close listener. A rejection of a resolve that ran under a
	 * suspension served nobody either: it is not reported (`resolve_failed`) and is no failure of the address; the
	 * address resolves again if the suspension was lifted meanwhile and a holder wants it.
	 */
	resolve(
		address: Address<K>,
		context: Context,
	): Promise<{
		readonly link: Link;
		readonly principal: P;
		readonly trusted?: boolean;
		readonly codec?: Codec;
		readonly limits?: PartLimits;
		readonly opened?: (incarnation: string) => void;
		readonly refused?: () => void;
	}>;
	/**
	 * The route's admission (slice 14 §2.3): asked once per principal and address with holds on the route, after
	 * `authorize`, before anything is resolved or forwarded for that principal. It declares what it reads (references,
	 * registries, derives, live queries, acting as this host) and returns a watchable of `allow(null)` or
	 * `deny(reason)`: until its first allow a hold is `loading`; a denial fails the principal's holds to the address
	 * `failed { denied }`, releases them at the address's host and rejects their calls `forbidden/revoked`; a later allow
	 * shows them `loading` and forwards them again. While what it reads has failed, the holds bound on the address's
	 * link stay, new ones wait, and a new link of the address holds nothing until it can be read again (fail closed).
	 * **It reads only contracts the app's API owns**: a route is base
	 * code, it never reloads and keeps the contract tokens it was built with. It may hold nothing placed behind this
	 * route (`invalid/cycle`). **With `admit`, `resolve` must return the link to the final provider that serves the
	 * address**, never to another relay: a hold released by a denial is forwarded again under its id once a `ping`
	 * sent on the allow was answered, which proves the released hold's replies have all arrived only when the peer
	 * that answers is the one that sent them.
	 */
	admit?(principal: P, address: Address<K>, self: AdmitSelf): Watchable<Admission<null>>;
};

/** What `host.route` returns: the app's controls of its addresses (D10b, R1). */
export type RouteHandle<K extends KindShape> = {
	/**
	 * Resolves `address` again now if it has holders and no link: its failure and its suspension end (a Retry button);
	 * an address nobody holds resolves at its next hold, and so does one whose holds the route's admission all denies
	 * or has not decided yet (nothing starts for them).
	 */
	retry(address: Address<K>): void;
	/**
	 * `retry`, except that a suspended address is left as it is: a failed one resolves again now if held, a suspended
	 * one stays suspended (a rollout clearing failures keeps a stopped address stopped).
	 */
	recover(address: Address<K>): void;
	/**
	 * Resolves nothing for `address` while it has holders: they wait `failed { waiting }` ("suspended") once its link is
	 * gone, and a `resolve` running meanwhile serves nobody unless the suspension ended first and a holder wants the
	 * address (a `retry`, the last holder's release followed by a new hold): its link is refused, closed with its
	 * `refused` told, and its rejection is no failure (the address resolves again when the suspension was lifted for a
	 * holder); the suspension ends with its last holder or `retry`. Whether it suspended the address (`false`: nobody
	 * holds it, nothing is kept).
	 */
	suspend(address: Address<K>): boolean;
};

/** What a `resolve` gives back: the link and how to take it. */
type Resolved = Awaited<ReturnType<RouteOptions<Principal, KindShape>["resolve"]>>;

/**
 * One address of a route: its path, whether its `resolve` runs (and its span, when recorded), why it fails its holders,
 * whether it is suspended.
 */
type Routed = {
	readonly address: Address;
	readonly path: Path;
	resolving: boolean;
	/** The running `resolve`'s span: holders attaching meanwhile link to it (decision "Shared work"). */
	span: TelemetrySpan | undefined;
	/** A rejected `resolve`, or a link closed before its handshake: its holders fail with it until the next resolve. */
	failure: ChordError | undefined;
	suspended: boolean;
	/**
	 * A suspension was in force while the running `resolve` ran (reset when one starts): its outcome serves nobody but
	 * a holder that wants the address once the suspension was lifted (a `retry`, the last holder's release followed by a
	 * new hold, which ask for a start; D120, D131).
	 */
	stoppedDuring: boolean;
};

/**
 * A host's route for one kind. An address is kept while it has holders, a link or a running `resolve`: a resolve whose
 * holds were all released meanwhile finishes, and its link is kept until it closes.
 */
export class Route {
	readonly kind: string;
	readonly #params: ParamsData;
	readonly #options: RouteOptions<Principal, KindShape>;
	readonly #host: AnyHost;
	/** The route's context, aborted when the host closes: every `resolve` and its links' work run under it. */
	readonly #context: Context;
	readonly #addresses = new Map<string, Routed>();
	/** The addresses' links, which tell their address when they close, and whether each completed its handshake. */
	readonly #links = new Map<HostLink, { readonly routed: Routed; greeted: boolean }>();
	/** Its admission's decisions, when it has an `admit`. */
	readonly #admission: RouteAdmission | undefined;

	constructor(kind: HostKind, options: RouteOptions<Principal, KindShape>, host: AnyHost, context: Context) {
		this.kind = kind.kind;
		this.#params = kindParams(kind);
		this.#options = options;
		this.#host = host;
		this.#context = context;
		const { admit } = options;
		if (admit !== undefined) {
			const asked = (principal: Principal, address: Address, self: AdmitSelf) => admit(principal, address, self);
			this.#admission = new RouteAdmission(host, this, asked, context);
		}
	}

	/**
	 * The path to the address with `params`, for a hold acting as `principal`: the params checked against the kind
	 * (`invalid/host_address`), then `authorize` (`forbidden` when it refuses; a throw is the hold's failure). A hold
	 * this route's own admission makes is refused `invalid/cycle`: it would wait on itself.
	 */
	path(params: unknown, principal: Principal | undefined, context: Context): Path {
		const address = checkAddress(this.kind, this.#params, params, context);
		if (principal === undefined || !this.#options.authorize(principal, address)) {
			throw forbidden(`${address.key}: not authorized`);
		}
		const admission = this.#admission;
		if (admission?.admitting(context) === true) {
			throw invalid("cycle", `${address.key}: a route's admission holds a type placed behind its own route`);
		}
		let routed = this.#addresses.get(address.key);
		if (routed === undefined) {
			const made: Routed = {
				address,
				path: new Path(
					(event) => this.#changed(made, event),
					() => made.suspended,
					admission?.gate(address, () => made.path),
				),
				resolving: false,
				span: undefined,
				failure: undefined,
				suspended: false,
				stoppedDuring: false,
			};
			routed = made;
			this.#addresses.set(address.key, made);
		}
		return routed.path;
	}

	/** `RouteHandle.retry`: the address's failure and suspension end; it resolves now if held and unlinked. */
	retry(key: string): void {
		const routed = this.#addresses.get(key);
		if (routed === undefined) return;
		routed.failure = undefined;
		routed.suspended = false;
		this.#resolveIfHeld(routed);
	}

	/** `RouteHandle.recover`: `retry`, except that a suspended address is left as it is. */
	recover(key: string): void {
		if (this.#addresses.get(key)?.suspended !== true) this.retry(key);
	}

	/**
	 * `RouteHandle.suspend`: a held address resolves nothing until `retry` or its last holder; unheld, nothing is kept.
	 * Whether it suspended the address.
	 */
	suspend(key: string): boolean {
		const routed = this.#addresses.get(key);
		if (routed === undefined || !routed.path.held) return false;
		routed.suspended = true;
		if (routed.resolving) routed.stoppedDuring = true;
		else if (routed.path.link === undefined) routed.path.unreachable(suspended(routed));
		return true;
	}

	/** One of this route's links completed its handshake: a later drop of it resolves its address again. */
	opened(link: HostLink): void {
		const entry = this.#links.get(link);
		if (entry !== undefined) entry.greeted = true;
	}

	/**
	 * One of this route's links closed: its address resolves again once while held if the link had completed its
	 * handshake, else its holders fail (no loop over a worker that dies at start).
	 */
	closed(link: HostLink): boolean {
		const entry = this.#links.get(link);
		if (entry === undefined) return false;
		this.#links.delete(link);
		const { routed } = entry;
		if (!entry.greeted) {
			routed.failure = new ChordError({
				code: "unavailable",
				message: `${routed.address.key}: the link closed before its handshake`,
			});
		}
		routed.path.disconnected(link);
		return true;
	}

	/** Every holder of every path of this route, linked or not (revocation ends a revoked principal's). */
	holders(): Upstream[] {
		return [...this.#addresses.values()].flatMap(({ path }) => path.holders());
	}

	/**
	 * An address's path changed without a link: a new holder resolves it (a failed address too: a new hold is a new
	 * request), a dropped link resolves it once (or fails it, closed before its handshake), the last holder's release
	 * forgets it (its failure and suspension too) unless its link or `resolve` keeps it.
	 */
	#changed(routed: Routed, event: PathEvent): void {
		if (this.#host.closing) return;
		switch (event.kind) {
			case "released":
				routed.suspended = false;
				this.#forgetIfUnused(routed);
				return;
			case "attached":
				if (routed.suspended) event.holder.unreachable(suspended(routed));
				else if (!routed.resolving) void this.#resolve(routed, event.holder.span);
				else if (routed.span !== undefined) event.holder.span?.addLink({ context: routed.span });
				return;
			case "dropped":
				if (this.#forgetIfUnused(routed)) return;
				// Held only by holds its admission holds back: nothing resolves for them.
				if (!routed.path.wanted) return;
				else if (routed.suspended) routed.path.unreachable(suspended(routed));
				else if (routed.failure !== undefined) routed.path.unreachable(routed.failure);
				else void this.#resolve(routed);
		}
	}

	/**
	 * Forgets `routed` when nothing keeps it (no holder, no link, no running `resolve`) and it is still its address's
	 * record: a callback the route ran (`refused`, a link's close listener) may have released it and held the address
	 * anew under a record of its own, which stays. Whether it forgot it.
	 */
	#forgetIfUnused(routed: Routed): boolean {
		const { path, address } = routed;
		if (path.held || path.link !== undefined || routed.resolving) return false;
		if (this.#addresses.get(address.key) !== routed) return false;
		this.#addresses.delete(address.key);
		return true;
	}

	/**
	 * Resolves the address if a holder wants its link (one the route's admission allows; any without an admission) and
	 * it has no link, no running `resolve` and no suspension.
	 */
	#resolveIfHeld(routed: Routed): void {
		const { path } = routed;
		if (!path.wanted || path.link !== undefined || routed.resolving || this.#host.closing) return;
		void this.#resolve(routed);
	}

	/**
	 * Runs `resolve` once for the address, in a `chord.resolve` root span linked to `trigger` (the span of the hold that
	 * started it, which links back), then hands its outcome on: `#rejected` or `#completed`.
	 */
	async #resolve(routed: Routed, trigger?: TelemetrySpan): Promise<void> {
		const key = routed.address.key;
		const adapter = this.#host.telemetry;
		const span = untraced(adapter)
			? undefined
			: new OpenSpan(adapter, "chord.resolve", {
					"chord.host": this.#host.spanHost,
					kind: this.kind,
					address: capped(key),
				});
		if (span !== undefined && trigger !== undefined) {
			span.span.addLink({ context: trigger });
			trigger.addLink({ context: span.span });
		}
		routed.resolving = true;
		routed.stoppedDuring = false;
		routed.span = span?.span;
		let resolved: Resolved;
		try {
			const context = span === undefined ? this.#context : withTelemetry(span.span, this.#context);
			resolved = await this.#options.resolve(routed.address, context);
		} catch (error) {
			// Settled in the reaction to the rejection, with no await before it: a reaction registered on the same promise
			// after this one (the workers' rollout recovering the address whose start failed) finds the route settled.
			routed.resolving = false;
			routed.span = undefined;
			this.#rejected(routed, error, span);
			return;
		}
		routed.resolving = false;
		routed.span = undefined;
		this.#completed(routed, resolved, span);
	}

	/**
	 * A rejected resolve. Once the host closes, nothing follows. One that ran under a suspension served nobody (a stop
	 * asked while it ran): it is no failure of the route and its span ends `refused` with the error; a starter reports a
	 * failure of its own itself. Its holders wait suspended while the suspension lasts; once it was lifted (a `retry`,
	 * the last holder's release) the address resolves again now if a holder wants it, else it goes (D120). Any other
	 * rejection fails the holders with its error until the next resolve, then it is reported (`resolve_failed`).
	 */
	#rejected(routed: Routed, error: unknown, span: OpenSpan<"chord.resolve"> | undefined): void {
		if (this.#host.closing) {
			resolveEnded(span, { kind: "failed", error });
			return;
		}
		if (routed.suspended) {
			resolveEnded(span, { kind: "refused", error });
			routed.path.unreachable(suspended(routed));
			return;
		}
		if (routed.stoppedDuring) {
			resolveEnded(span, { kind: "refused", error });
			if (!this.#forgetIfUnused(routed)) this.#resolveIfHeld(routed);
			return;
		}
		resolveEnded(span, { kind: "failed", error });
		// Settled before the report: an `onError` that suspends the address (a circuit breaker) acts on the settled
		// address, and nothing of this resolve tells its holders anything after it.
		this.#settle(routed, asChordError(error, routed.address.key));
		this.#host.report({ kind: "resolve_failed", address: routed.address.key, error });
	}

	/**
	 * A resolve that returned a link. Once the host closes, while its address is still suspended, or when it ran under
	 * a suspension the last holder's release lifted and nobody holds the address now (a stop nothing asked to undo:
	 * D131), the link serves nobody: refused (`refused`, then closed). Otherwise it is taken; one closed already fails
	 * the holders.
	 */
	#completed(routed: Routed, resolved: Resolved, span: OpenSpan<"chord.resolve"> | undefined): void {
		const key = routed.address.key;
		if (this.#host.closing || routed.suspended || (routed.stoppedDuring && !routed.path.held)) {
			resolveEnded(span, { kind: "refused" });
			resolved.refused?.();
			resolved.link.close();
			if (this.#host.closing) return;
			// `refused` or the link's close listener may have lifted the suspension (a `retry` resolving again) or released
			// the last holder, which forgets this record and its suspension (a hold made then has a record of its own):
			// only a record still suspended has holders to tell; an unheld one with nothing under way goes.
			if (routed.suspended) routed.path.unreachable(suspended(routed));
			else this.#forgetIfUnused(routed);
			return;
		}
		const { link: made, opened, refused: _refused, ...options } = resolved;
		const link = this.#host.routeLink(made, options, this.#context, opened);
		if (!link.open) {
			const error = new ChordError({ code: "unavailable", message: `${key}: the link closed before its handshake` });
			resolveEnded(span, { kind: "failed", error });
			this.#settle(routed, error);
			return;
		}
		resolveEnded(span, { kind: "linked" });
		routed.failure = undefined;
		// A peer that greeted first had its `hello` handled while the link was made, before it was registered here.
		this.#links.set(link, { routed, greeted: link.greeted });
		routed.path.connected(link);
	}

	/**
	 * A resolve failed with `error` (its address not suspended): its holders fail `failed { waiting }` with it (they stay
	 * on its path for its next link), or the address goes when nobody holds it any more.
	 */
	#settle(routed: Routed, error: ChordError): void {
		if (this.#forgetIfUnused(routed)) return;
		// Kept for its holders until its next link: an inert copy (a resolver's throw keeps the code it called).
		const kept = keptError(error);
		routed.failure = kept;
		routed.path.unreachable(kept);
	}
}

/**
 * How a resolve ended, for its span: its link taken, refused (a link or a rejection that served nobody; no error
 * status), or failed.
 */
type ResolveEnd =
	| { readonly kind: "linked" }
	| { readonly kind: "refused"; readonly error?: unknown }
	| { readonly kind: "failed"; readonly error: unknown };

/** A resolve's span ends with `end` as its outcome: a failure with error status, a refused rejection's error kept. */
function resolveEnded(span: OpenSpan<"chord.resolve"> | undefined, end: ResolveEnd): void {
	if (span === undefined) return;
	if (end.kind === "failed") spanFailed(span.span, "resolve_failed", end.error);
	else if (end.kind === "refused" && end.error !== undefined)
		span.span.setAttributes({ error: spanMessage(end.error) });
	span.span.setAttributes({ outcome: end.kind });
	span.end();
}

/** The failure holders of a suspended address see. */
function suspended(routed: Routed): ChordError {
	return new ChordError({ code: "unavailable", message: `${routed.address.key}: suspended` });
}
