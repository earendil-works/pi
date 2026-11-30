// The things store's persisted jobs, the pieces they share (Chord §15: intent in the commit, the run after it, the
// finish dropping the record): a hook that throws is retried in its run, with backoff and without end, its attempts
// and last error in the run's state. A crash kills the process, so a run reaches `restart_limit` (cut off five times
// in a row) across process starts; its finish runs at the next start and starts it again, carrying that process's
// incarnation (`crashedIn`). In that process the new run waits for new code (another registration of the kind's hooks
// or family member: a reload or an install) before it runs; a later process start is possibly new code, so there it
// runs at once, and a hook still broken crashes up to five more times before the next chain waits. Never given up,
// never looping within a process.

import {
	type Context,
	type Ctx,
	defineState,
	int,
	type JobCtx,
	type NativeWatchable,
	type Outcome,
	obj,
	opt,
	type P4Principal,
	reportError,
	type Static,
	sleep,
	str,
	type TableItem,
	until,
	withCancel,
} from "@earendil-works/p4/v1";
import type { ThingHook } from "./contract.server.ts";
import type { FamilyMembersTable } from "./family.ts";

/** A run's tries of work that throws: how many failed, and the last failure's text. */
const Retries = obj({ attempts: int(), error: opt(str()) });

/** The state document of a job whose run retries (`retrying`), persisted with the run. */
export const RetryState = defineState("things.job.retry", {
	schema: Retries,
	version: 1,
	initial: () => ({ attempts: 0 }),
	persist: true,
	// Two fields: every change stores the whole value.
	checkpointWhen: () => true,
});

/** The run's ctx of a job with `RetryState`. */
export type RetryCtx = JobCtx<P4Principal, Static<typeof Retries>>;

/** The args a job started again after `restart_limit` carries: the incarnation of the process its finish ran in. */
export const CHAINED = { crashedIn: opt(str()) };

/** What `CHAINED` adds to a job's args. */
export type Chained = { readonly crashedIn?: string };

/** The delay after a first failure; it doubles up to `LONGEST`. */
const FIRST_DELAY = 1_000;
const LONGEST = 60_000;

/** This host's incarnation (Chord mints one per process): a run's or the store's own `ctx`'s. */
export function incarnationOf(ctx: Ctx<P4Principal>): string {
	return ctx.incarnation;
}

/**
 * The args of the run that takes over `outcome`'s, when it was cut off by crashes five times in a row: the same args,
 * marked as crashed in `incarnation` (the process its finish runs in); otherwise `undefined` (done, threw, aborted).
 */
export function chainedArgs<A extends Chained>(
	outcome: Outcome<A, unknown, unknown>,
	incarnation: string,
): A | undefined {
	if (outcome.kind !== "failed" || outcome.error.kind !== "restart_limit") return undefined;
	return { ...outcome.args, crashedIn: incarnation };
}

/**
 * Tries `once` until it succeeds: each failure reported (`what`), counted in the run's state with its text, then
 * tried again after 1 s, doubling to 60 s. The run's abort ends it (rethrown).
 */
export async function retrying(what: string, once: (ctx: RetryCtx) => Promise<void>, ctx: RetryCtx): Promise<void> {
	for (let delay = FIRST_DELAY; ; delay = Math.min(delay * 2, LONGEST)) {
		try {
			await once(ctx);
			return;
		} catch (error) {
			if (ctx.abortSignal?.aborted === true) throw error;
			reportError(`${what}; tried again`, error, ctx);
			const text = error instanceof Error ? error.message : String(error);
			await ctx.state.change((draft) => {
				draft.attempts++;
				draft.error = text;
			}, ctx);
			await sleep(delay, ctx);
		}
	}
}

/** The kinds' hooks, as the things store reads them (`self.registry(ThingHooks)`). */
export type HooksRegistry = NativeWatchable<ReadonlyMap<string, TableItem<ThingHook>>>;

/** The family members' server parts, as the things store reads them (`self.registry(FamilyMemberRegistries.server)`). */
export type MembersRegistry = NativeWatchable<FamilyMembersTable>;

/**
 * Resolves once kind `kind`'s hooks or its family member `familyMember`'s entry is another registration than the one
 * current now (a reload, an install or an uninstall), compared by identity.
 */
export async function untilRegistrationChange(
	hooks: HooksRegistry,
	members: MembersRegistry,
	kind: string,
	familyMember: string,
	ctx: Context,
): Promise<void> {
	const hook = hooks.value.get(kind);
	const member = members.value.get(kind)?.get(familyMember);
	await untilEither(
		hooks,
		(now) => now.get(kind) !== hook,
		members,
		(now) => now.get(kind)?.get(familyMember) !== member,
		ctx,
	);
}

/** Resolves once the hooks or the family members are another registration than now (any kind's, by identity). */
export async function untilAnyRegistrationChange(
	hooks: HooksRegistry,
	members: MembersRegistry,
	ctx: Context,
): Promise<void> {
	const [hooksNow, membersNow] = [hooks.value, members.value];
	await untilEither(
		hooks,
		(now) => now !== hooksNow,
		members,
		(now) => now !== membersNow,
		ctx,
	);
}

/** `find`'s first defined answer: asked now, and again after every change of the hooks or the family members. */
export async function untilRegistered<T>(
	hooks: HooksRegistry,
	members: MembersRegistry,
	find: () => T | undefined,
	ctx: Context,
): Promise<T> {
	for (;;) {
		const found = find();
		if (found !== undefined) return found;
		await untilAnyRegistrationChange(hooks, members, ctx);
	}
}

/** Resolves once `a` satisfies `doneA` or `b` satisfies `doneB`; the other wait is cancelled. */
async function untilEither<A, B>(
	a: NativeWatchable<A>,
	doneA: (value: A) => boolean,
	b: NativeWatchable<B>,
	doneB: (value: B) => boolean,
	ctx: Context,
): Promise<void> {
	const waiting = withCancel(ctx);
	const waits = [until(a, doneA, waiting.context), until(b, doneB, waiting.context)];
	// The wait that loses rejects with the cancel: nothing to report.
	for (const wait of waits) wait.catch(() => {});
	try {
		await Promise.race(waits);
	} finally {
		waiting.cancel();
	}
}
