// A Chord call scope from Durable code (Chord design §24, "Chord from Durable code"): Durable's tools, hooks and sections
// get a `Context`, never a Chord `ctx`. The harness opens Durable with a base context carrying the worker's host under
// `ChordHostKey`; every phase context, a tool's included, inherits it, and `chord(fn, context)` runs `fn` in a root
// scope of that host: as the session's worker, its references released when `fn` settles.

import type { Ctx, Host } from "@earendil-works/chord";
import { type Context, createContextKey, withContextValue } from "@earendil-works/chord/context";
import type { P4Principal } from "../../app.ts";

/** The key under which a Durable context carries the session worker's host. */
const ChordHostKey = createContextKey<Host<P4Principal>>("p4.chord-host");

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
	const host = context.value(ChordHostKey);
	if (host === undefined) throw new Error("chord: this context carries no worker host (not a harness context)");
	return host.root(fn, context);
}
