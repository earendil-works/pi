// A Chord call scope from Durable code (Chord design §24, "Chord from Durable code"): Durable's tools, hooks and sections
// get a `Context`, never a Chord `ctx`. The harness opens Durable with a base context carrying the worker's host under
// `ChordHostKey`; every phase context, a tool's included, inherits it, and `chord(fn, context)` runs `fn` in a root
// scope of that host: as the session's worker, its references released when `fn` settles. `hold(Type, params, context)`
// keeps one reference as the session's worker for as long as `context` lasts (a part's `ready` or `effect` context, a
// tool call's), released at its abort: the harness aborts each such context at its end and at its close, and Durable
// aborts an invocation's signal when it ends, also on success.

import type { Contract, Ctx, Host, ParamsOf, Reference } from "@earendil-works/chord";
import { type Context, createContextKey, withContextValue } from "@earendil-works/chord/context";
import type { P4Principal } from "../../../app.ts";

/** The key under which a Durable context carries the session worker's host. */
const ChordHostKey = createContextKey<Host<P4Principal>>("pi.chord-host");

/** `context` carrying `host`, for `chord()` in every context derived from it (the harness's base context). */
export function withChordHost(host: Host<P4Principal>, context: Context): Context {
	return withContextValue(ChordHostKey, host, context);
}

/**
 * Runs `fn` as the session's worker in a call scope of its own (`host.root`), its references released when `fn`
 * settles, `context` aborting it; `context` is a Durable context of the harness. A context without the worker's host is
 * a programming error of the caller: it throws.
 */
export function chord<T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>, context: Context): Promise<T> {
	return hostOf("chord", context).root(fn, context);
}

/**
 * A reference to `Type(params)` held as the session's worker until `context` is aborted, released then. Throws before
 * holding anything when `context` carries no worker host (not a harness context, as `chord()`), has no abort signal
 * (nothing would ever release it) or is aborted already.
 */
export function hold<C extends Contract>(Type: C, params: ParamsOf<C>, context: Context): Reference<C> {
	const host = hostOf("hold", context);
	const signal = context.abortSignal;
	if (signal === undefined) throw new Error("hold: this context has no abort signal (nothing would release the hold)");
	if (signal.aborted) throw new Error("hold: this context is aborted already");
	const ref = host.hold(Type, params, context);
	signal.addEventListener("abort", () => ref.release(), { once: true });
	return ref;
}

/** The worker's host `context` carries; throws for a context without it (a programming error of `caller`'s caller). */
function hostOf(caller: string, context: Context): Host<P4Principal> {
	const host = context.value(ChordHostKey);
	if (host === undefined) throw new Error(`${caller}: this context carries no worker host (not a harness context)`);
	return host;
}
