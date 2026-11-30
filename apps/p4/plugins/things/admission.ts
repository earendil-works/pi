// The one admission of every kind (`admitThing`, decision 6) and what it derives from: `Gives`, one local object per
// workspace and caller that follows the store's access index through the handle the store contributes
// (`AccessHandles`, decision 84). A held thing's admission runs no query of its own for a person or an agent: it
// reads its caller's answer for the thing from `Gives` and grants the answer's ticks (Chord takes their closure and
// adds the members they give, decision 172), with the thing's name, or denies with a message the person sees.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Contract,
	deny,
	type FacetHost,
	type P4Principal,
	ticksOf,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import type { Answers } from "./access.ts";
import { callerOfKey, callerOfPrincipal, SERVER } from "./callers.ts";
import { AccessHandles, Gives, ThingsStore } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Answer } from "./rules.ts";

/** What a thing's object is admitted with: its kind's ticks granted, who calls, and the thing's name. */
export type ThingAdmitted = { readonly granted: string[]; readonly caller: Caller; readonly name: string };

/** One decision of the admission: `allow` of an admitted value, or a denial. */
type Decision = Admission<ThingAdmitted>;

/**
 * The admission of a kind's object (contract `contract`):
 * - the server is granted every tick of the contract while the thing exists (target §22: a gone thing's row denies
 *   server code that holds an old reference);
 * - anyone else what their answer for the thing in the workspace gives (through `Gives`, live), or denied with
 *   `notGiven` when they get nothing there or the thing is of another kind (an id held under the wrong contract);
 * - while the index reads the thing at another version of the kind than this contract's (its plugin just reloaded),
 *   the names would mean something else: denied with `catchingUp` until its answer is read anew.
 * Each answer's decision is made once and kept while the answer object lives (the index hands out a new one on every
 * change).
 */
export function admitThing(contract: Contract) {
	const decided = decidedOnce<Answer, Decision>();
	const all = ticksOf(contract).map(({ name }) => name);
	return (
		{ workspace, thing }: { readonly workspace: string; readonly thing: string },
		principal: P4Principal,
		self: AdmitSelf,
	): Watchable<Decision> => {
		if (principal.kind === "server") {
			const row = self.liveQuery(self.get(ThingsStore, {}).things.one, { thing }, { first: 1 });
			return self.derive([row], ([{ rows }]) => {
				const found = rows[0];
				if (found === undefined || found.kind !== contract.name) return DENIED;
				return allow({ granted: all, caller: SERVER, name: found.name });
			});
		}
		const caller = callerOfPrincipal(principal);
		const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
		return self.derive([gives], ([answers]) => {
			const mine = answers[thing];
			if (mine === undefined || mine.kind !== contract.name) return DENIED;
			if (mine.version !== contract.version) return CATCHING_UP;
			return decided(mine, () => allow({ granted: [...mine.ticks], caller, name: mine.name }));
		});
	};
}

/**
 * An admission's decisions, one per source object (an answer, a row): made at its first read and kept while the source
 * lives (the index hands out a new answer on every change, a live query a new row; an unchanged one keeps its object).
 * So a re-derive over an unchanged source hands Chord the same decision, which it reads no more (no walk of its value).
 */
export function decidedOnce<K extends object, D extends object>(): (source: K, decide: () => D) => D {
	const decisions = new WeakMap<K, D>();
	return (source, decide) => {
		let decision = decisions.get(source);
		if (decision === undefined) {
			decision = decide();
			decisions.set(source, decision);
		}
		return decision;
	};
}

/** The denial of a caller given nothing here: one value, so an unchanged denial is the same decision. */
export const DENIED: Admission<never> = deny("things: nothing given here", messages.message("notGiven"));

/** The denial while the index reads a reloaded kind's grants anew (see `admitThing`). */
const CATCHING_UP: Admission<never> = deny(
	"things: the kind's grants are being read again",
	messages.message("catchingUp"),
);

/** Serves `Gives` on `host`: what a workspace gives one caller, following the access index the store contributes. */
export function serveGives(host: FacetHost<P4Principal>): void {
	host.serve(Gives, ({ workspace, caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended (it failed) ends this one's watchers: the next store's handle attaches again.
		self.retryOn(handles);
		return {
			answers: self.follow<Answers>(async (observer, ctx) => {
				// During a reload the store's next object contributes its index after this one's next attempt may
				// start: it waits (loading, so admissions keep their decisions), never attaching to an index that
				// ended.
				for (;;) {
					const handle = await until(handles, (found) => found?.open === true, ctx);
					const attached = await handle!.attach(workspace, callerOfKey(caller), observer, ctx);
					if (attached !== undefined) return attached;
				}
			}) as Watchable<Answers>,
		};
	});
}
