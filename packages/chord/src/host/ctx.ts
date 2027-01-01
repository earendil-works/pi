// The `ctx` a method handler gets (§8): its call's context, who called, the calling host's incarnation and the origin
// its link was admitted from, call-scoped references, this host's registries and child spans (`ctx.trace`, slice 9), its
// node of the call chain (old work during a reload, whether a commit under it passed the seal fence); and the abort
// signal of a call's context, linked to long-lived sources until it settles.

import type { SpanAttributes, TelemetrySpan } from "@earendil-works/pi-telemetry";
import { abortFrom } from "../context/abort-origin.ts";
import { type Context, type ContextKey, withAbortSignal, withoutAbortSignal, withTelemetry } from "../context/index.ts";
import type { Contract, ParamsOf } from "../contracts/index.ts";
import { ChordError, type Principal } from "../data/index.ts";
import type { Registry, RegistryValue } from "../registries/index.ts";
import { ended, untraced } from "../telemetry.ts";
import { CALL_CHAIN, type CallNode, type OldWorkSource } from "./call-chain.ts";
import type { AnyHost, GetOptions } from "./host.ts";
import type { Binding, Reference } from "./reference.ts";

/** A handler's context. */
export interface Ctx<P extends Principal = Principal> extends Context {
	/** The caller as its link stamped it; on a local object's handler the host's principal (none on a client). */
	readonly principal: P | undefined;
	/** The calling host's incarnation over a link, this host's otherwise (R20). */
	readonly incarnation: string;
	/**
	 * The web origin an entry point admitted the link this call arrived on from (`accept`'s `admittedOrigin`: the HTTP
	 * links endpoint's `request.origin`); none for any other call: this host's own, a local object's handler, over a parent
	 * or route link, a hold relayed from another host, a root, a routine.
	 */
	readonly admittedOrigin: string | undefined;
	/**
	 * A reference as the caller (`principal`) sees it, released when the handler settles; afterwards `get` throws
	 * `released`.
	 */
	get<C extends Contract>(Type: C, params: ParamsOf<C>, options?: GetOptions): Promise<Reference<C>>;
	/**
	 * Registry `R`'s composed value on this host, once usable, as `host.registry` resolves it: a handler reads what it
	 * didn't declare with `self.registry`, and its object goes live without it. Its `value` is the composition at each
	 * read, so read it where it is used. A handler that settled is refused `released`, as `get` is, one waiting too.
	 */
	registry<C, V>(R: Registry<C, V>, options?: GetOptions): Promise<RegistryValue<V>>;
	/**
	 * Runs `fn` in a child span `name` of this ctx's span (`telemetry`) with its host's `chord.host` and `attributes`:
	 * `fn` gets a child ctx (the same principal, incarnation, signal and `get`, its references this ctx's), so calls
	 * inside are parented under it. A throw marks the span failed (`trace_failed`; a cancel keeps it ok) and is rethrown.
	 * Without an adapter that records, `fn` gets this ctx.
	 */
	trace<T>(name: string, attributes: SpanAttributes, fn: (ctx: Ctx<P>) => Promise<T>): Promise<T>;
}

/**
 * Who makes a call: the principal it acts as, its host's incarnation, and the web origin its link was admitted from
 * (only for a hold arriving on an accepted link: never sent, never part of a sharing key).
 */
export type Caller = {
	readonly principal: Principal | undefined;
	readonly incarnation: string;
	readonly admittedOrigin?: string;
};

/**
 * The ctx of one handler run (or root scope): its references are released by `settle` when it settled. A method
 * call's ctx is its own node of the call chain (`on`: the attempt it runs on), so the chain costs no allocation.
 */
export class CallContext implements Ctx, CallNode {
	readonly principal: Principal | undefined;
	readonly incarnation: string;
	readonly admittedOrigin: string | undefined;
	readonly #context: Context;
	readonly #host: AnyHost;
	/** The attempt a method call runs on; `undefined` for a root scope, a routine or a job run (no chain node). */
	readonly #on: OldWorkSource | undefined;
	/** The references taken with `get`; `undefined` once the handler settled. */
	#references: Binding[] | undefined = [];
	/** Aborted when the handler settles: a `get` still waiting gives up and releases its reference. By the first. */
	#settling: AbortController | undefined;
	/** Set once a commit under this call passed the seal fence (`commit`). */
	#committed = false;

	constructor(context: Context, caller: Caller, host: AnyHost, on?: OldWorkSource) {
		this.#context = context;
		this.principal = caller.principal;
		this.incarnation = caller.incarnation;
		this.admittedOrigin = caller.admittedOrigin;
		this.#host = host;
		this.#on = on;
	}

	get abortSignal(): AbortSignal | undefined {
		return this.#context.abortSignal;
	}

	get telemetry(): Context["telemetry"] {
		return this.#context.telemetry;
	}

	value<T>(key: ContextKey<T>): T | undefined {
		// A method call's ctx is its chain node; the key's type is `CallNode`, which this is.
		if (key.token === CALL_CHAIN.token && this.#on !== undefined) return this as unknown as T;
		return this.#context.value(key);
	}

	/** The attempt its handler runs on (only read through `CALL_CHAIN`, which a method call's ctx answers). */
	get on(): OldWorkSource {
		return this.#on!;
	}

	/** The chain of the call that made this one. */
	up(): CallNode | undefined {
		return this.#context.value(CALL_CHAIN);
	}

	/**
	 * A commit under this call passed the seal fence: this call and the calls above it on this host are committed, so a
	 * change of their objects' admission answers them with their results (§6, "Admission"). Stops at a call marked
	 * already: the calls above it were marked with it.
	 */
	commit(): void {
		if (this.#committed) return;
		this.#committed = true;
		this.up()?.commit();
	}

	/** Whether a commit under this call passed the seal fence. */
	get committed(): boolean {
		return this.#committed;
	}

	toString(): string {
		return `${this.#context}.Ctx`;
	}

	/** Its host's `chord.host`, for its child spans. */
	get spanHost(): string {
		return this.#host.spanHost;
	}

	async get<C extends Contract>(Type: C, params: ParamsOf<C>, options: GetOptions = {}): Promise<Reference<C>> {
		// A settled scope refuses `released` whatever aborted it; an aborted call creates nothing.
		if (this.#references === undefined) throw settled(`${Type.name}: ctx.get`);
		this.#context.abortSignal?.throwIfAborted();
		// Made for the caller: its principal and its origin's incarnation travel with the reference's holds.
		const caller = { principal: this.principal, incarnation: this.incarnation };
		this.#settling ??= new AbortController();
		// Under this ctx itself: the getter belongs to the call's chain (old work during a reload).
		const scoped = withLinkedAbortSignal(this.#settling.signal, this);
		let binding: Binding;
		try {
			binding = await this.#host.acquire(Type, params, caller, scoped.context, options);
		} catch (error) {
			throw this.#references === undefined ? settled(`${Type.name}: ctx.get`) : error;
		} finally {
			scoped.release();
		}
		// A get that finished in the turn its handler settled: nobody releases its reference later.
		if (this.#references === undefined) {
			binding.release();
			throw settled(`${Type.name}: ctx.get`);
		}
		this.#references.push(binding);
		// The binding was built from `Type`'s members.
		return binding.reference as Reference<C>;
	}

	async registry<C, V>(R: Registry<C, V>, options: GetOptions = {}): Promise<RegistryValue<V>> {
		const what = `registry ${R.name}: ctx.registry`;
		if (this.#references === undefined) throw settled(what);
		this.#context.abortSignal?.throwIfAborted();
		// The host's own value, which outlives the call: nothing to release. Usable, as nearly always, nothing waits.
		const usable = this.#host.usableRegistry(R);
		if (usable !== undefined) return usable;
		this.#settling ??= new AbortController();
		const scoped = withLinkedAbortSignal(this.#settling.signal, this);
		try {
			return await this.#host.registry(R, scoped.context, options);
		} catch (error) {
			throw this.#references === undefined ? settled(what) : error;
		} finally {
			scoped.release();
		}
	}

	trace<T>(name: string, attributes: SpanAttributes, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
		return traceUnder(this, name, attributes, fn);
	}

	/** Its child under `span` (`ctx.trace`), every member kept. */
	traced(span: TelemetrySpan): Ctx {
		return new SpanCtx(this, span);
	}

	/** The handler settled: its references are released, waiting gets give up, and `get` throws from now on. */
	settle(): void {
		const references = this.#references ?? [];
		this.#references = undefined;
		this.#settling?.abort();
		for (const binding of references) binding.release();
	}
}

/**
 * A ctx that makes its child under a span (`ctx.trace`): the same kind of ctx (a job's has `jobId` and `state`), and
 * its host's `chord.host`.
 */
type Traceable = Ctx & { readonly spanHost: string; traced(span: TelemetrySpan): Ctx };

/**
 * `ctx.trace` of `ctx`: `fn` in a child span with its child ctx; with nothing recorded, `fn` with `ctx` itself. Either
 * way a synchronous throw of `fn` rejects (review L5: recording changes nothing `fn` sees but its span).
 */
function traceUnder<T>(
	ctx: Traceable,
	name: string,
	attributes: SpanAttributes,
	fn: (ctx: Ctx) => Promise<T>,
): Promise<T> {
	const parent = ctx.telemetry;
	// Plugin code: a synchronous throw becomes the rejection.
	if (untraced(parent)) return (async () => fn(ctx))();
	return parent.startSpan({ name, attributes: { "chord.host": ctx.spanHost, ...attributes } }, async (span) => {
		try {
			return await fn(ctx.traced(span));
		} catch (error) {
			ended(span, "trace_failed", error, ctx.abortSignal);
			throw error;
		}
	});
}

/** A ctx under a child span (`ctx.trace`): its parent's caller, signal and references, `telemetry` the span. */
export class SpanCtx implements Ctx {
	readonly #parent: Traceable;
	readonly #context: Context;

	constructor(parent: Traceable, span: TelemetrySpan) {
		this.#parent = parent;
		this.#context = withTelemetry(span, parent);
	}

	/** Its host's `chord.host`, for its child spans. */
	get spanHost(): string {
		return this.#parent.spanHost;
	}

	get principal(): Principal | undefined {
		return this.#parent.principal;
	}

	get incarnation(): string {
		return this.#parent.incarnation;
	}

	get admittedOrigin(): string | undefined {
		return this.#parent.admittedOrigin;
	}

	get abortSignal(): AbortSignal | undefined {
		return this.#context.abortSignal;
	}

	get telemetry(): Context["telemetry"] {
		return this.#context.telemetry;
	}

	value<T>(key: ContextKey<T>): T | undefined {
		return this.#context.value(key);
	}

	toString(): string {
		return `${this.#parent}.Trace`;
	}

	get<C extends Contract>(Type: C, params: ParamsOf<C>, options?: GetOptions): Promise<Reference<C>> {
		return this.#parent.get(Type, params, options);
	}

	registry<C, V>(R: Registry<C, V>, options?: GetOptions): Promise<RegistryValue<V>> {
		return this.#parent.registry(R, options);
	}

	trace<T>(name: string, attributes: SpanAttributes, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
		return traceUnder(this, name, attributes, fn);
	}

	/** Its child under `span`, of its own kind. */
	traced(span: TelemetrySpan): Ctx {
		return new SpanCtx(this, span);
	}
}

/** The refusal of `what`, asked of a ctx whose handler settled. */
function settled(what: string): ChordError {
	return new ChordError({ code: "released", reason: "settled", message: `${what} after its call settled` });
}

/**
 * A child of `context` aborted by `signal` and by the caller's signal (the caller's reason first) until `release()`,
 * which the call runs when it settles; it remembers which aborted it (`abortOrigin`). Not `AbortSignal.any`: before
 * Node 24.16.0 it keeps cleanup entries per call for as long as its sources live (nodejs/node#62367), and a call's
 * sources (its attempt, its reference) live long.
 * Without a caller's signal the child is aborted by `signal` itself and `release` does nothing.
 */
export function withLinkedAbortSignal(
	signal: AbortSignal,
	context: Context,
): { readonly context: Context; release(): void } {
	const caller = context.abortSignal;
	if (caller === undefined) return { context: withAbortSignal(signal, context), release: NOTHING };
	return linkTo(new AbortController(), [caller, signal], context);
}

const NOTHING = (): void => {};

/**
 * A child of `context` aborted by its own `abort` and by the caller's signal until `release()`, which the call runs
 * when its answer settles; it remembers which aborted it (`abortOrigin`). A call on an admitted attempt: the attempt
 * aborts each such call itself, so a change of its admission can pass by the calls that committed. When the attempt
 * aborts it, the link to the caller stays until the answer settles (`release`); a caller's abort meanwhile changes
 * nothing (`abortFrom`: the first cause stays).
 */
export function withOwnAbortSignal(context: Context): {
	readonly context: Context;
	readonly abort: AbortController;
	release(): void;
} {
	const abort = new AbortController();
	const caller = context.abortSignal;
	if (caller === undefined) return { context: withAbortSignal(abort.signal, context), abort, release: NOTHING };
	const { context: linked, release } = linkTo(abort, [caller], context);
	return { context: linked, abort, release };
}

/**
 * `context` under `controller`'s signal, aborted by the first of `sources` to abort (with its reason, named as the
 * origin), which detaches the others; `release()` detaches them all.
 */
function linkTo(
	controller: AbortController,
	sources: readonly AbortSignal[],
	context: Context,
): { readonly context: Context; release(): void } {
	const listeners = sources.map((source) => {
		const forward = (): void => {
			release();
			abortFrom(controller, source);
		};
		return [source, forward] as const;
	});
	const release = (): void => {
		for (const [source, forward] of listeners) source.removeEventListener("abort", forward);
	};
	const aborted = listeners.find(([source]) => source.aborted);
	if (aborted !== undefined) abortFrom(controller, aborted[0]);
	else for (const [source, forward] of listeners) source.addEventListener("abort", forward, { once: true });
	return { context: withAbortSignal(controller.signal, withoutAbortSignal(context)), release };
}
