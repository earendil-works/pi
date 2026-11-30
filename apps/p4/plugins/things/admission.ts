// The one admission of every kind (`admitThing`, decision 6) and what it derives from: `Gives`, one local object per
// workspace and caller that follows the store's access index through the handle the store contributes
// (`AccessHandles`, decision 84). A held thing's admission runs no query of its own for a person or an agent: it
// reads its caller's answer for the thing from `Gives` and grants the answer's ticks (Chord takes their closure and
// adds the members they give, decision 172), with the thing's name, or denies with a message the person sees. A
// family's thing (`admitFamilyThing`, target §7) is admitted with its family member and whether that member is
// installed now (the server's registry has it, and the thing's config is no newer than the member's code): a member
// installed or removed re-admits the holders of its things once, with `implement`'s `familyMember` set or not.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Contract,
	deny,
	type FacetHost,
	type P4Principal,
	type Static,
	ticksOf,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import type { Answers } from "./access.ts";
import { callerOfKey, callerOfPrincipal, SERVER } from "./callers.ts";
import { AccessHandles, Gives, type ThingRow, ThingsStore } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import { FamilyMemberRegistries, type FamilyMembersTable, memberVersionOf } from "./family.ts";
import { messages } from "./messages.ts";
import type { Answer } from "./rules.ts";

/** What a thing's object is admitted with: its kind's ticks granted, who calls, and the thing's name. */
export type ThingAdmitted = { readonly granted: string[]; readonly caller: Caller; readonly name: string };

/** What a family's thing's object is admitted with besides: its family member, and whether it is installed now. */
export type FamilyAdmitted = ThingAdmitted & { readonly familyMember: string; readonly installed: boolean };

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
			return self.derive([serverRow(thing, self)], ([found]) =>
				serverDecision(found, contract, ({ name }) => allow({ granted: all, caller: SERVER, name })),
			);
		}
		const caller = callerOfPrincipal(principal);
		return self.derive([givesOf(workspace, principal, self)], ([answers]) => {
			const mine = admissible(answers[thing], contract);
			if (mine.kind === "denied") return mine.decision;
			return decided(mine.answer, () => allow({ granted: [...mine.answer.ticks], caller, name: mine.answer.name }));
		});
	};
}

/**
 * The admission of a family's object (contract `contract`, target §7): `admitThing`'s, its admitted value with the
 * thing's family member and whether it is installed now (`installedNow`), read from the server's family-member
 * registry beside the answer. A registry change that leaves a thing's installedness as it was hands Chord the same
 * decision (one per answer and installedness), so only a member installed or removed re-admits its things' holders.
 */
export function admitFamilyThing(contract: Contract) {
	const installedDecision = decidedOnce<Admission<FamilyAdmitted>>();
	const removedDecision = decidedOnce<Admission<FamilyAdmitted>>();
	const all = ticksOf(contract).map(({ name }) => name);
	return (
		{ workspace, thing }: { readonly workspace: string; readonly thing: string },
		principal: P4Principal,
		self: AdmitSelf,
	): Watchable<Admission<FamilyAdmitted>> => {
		const members = self.registry(FamilyMemberRegistries.server);
		const handles = self.registry(AccessHandles);
		/** Whether the thing's member is installed for it now; a config newer than its code reported where found. */
		const installed = (table: FamilyMembersTable, familyMember: string, memberVersion: number) => {
			const now = installedNow(table, contract.name, familyMember, memberVersion);
			if (now === "newer") handles.value?.reportNewer(thing, familyMember, memberVersion);
			return now === "installed";
		};
		if (principal.kind === "server") {
			return self.derive([serverRow(thing, self), members], ([found, table]) =>
				serverDecision(found, contract, ({ name, familyMember, version }) =>
					allow({
						granted: all,
						caller: SERVER,
						name,
						familyMember,
						installed: installed(table, familyMember, version),
					}),
				),
			);
		}
		const caller = callerOfPrincipal(principal);
		return self.derive([givesOf(workspace, principal, self), members], ([answers, table]) => {
			const mine = admissible(answers[thing], contract);
			if (mine.kind === "denied") return mine.decision;
			const { answer } = mine;
			const now = installed(table, answer.familyMember, answer.memberVersion);
			return (now ? installedDecision : removedDecision)(answer, () =>
				allow({
					granted: [...answer.ticks],
					caller,
					name: answer.name,
					familyMember: answer.familyMember,
					installed: now,
				}),
			);
		});
	};
}

/** The server's admission reads the thing's row (target §22: a gone thing's row denies server code that holds it). */
function serverRow(thing: string, self: AdmitSelf): Watchable<Static<typeof ThingRow> | undefined> {
	const row = self.liveQuery(self.get(ThingsStore, {}).things.one, { thing }, { first: 1 });
	return self.derive([row], ([{ rows }]) => rows[0]);
}

/** The server's decision on a thing whose row is `found`: denied once it is gone, or of another kind; else `allowed`. */
function serverDecision<A>(
	found: Static<typeof ThingRow> | undefined,
	contract: Contract,
	allowed: (found: Static<typeof ThingRow>) => Admission<A>,
): Admission<A> {
	if (found === undefined || found.kind !== contract.name) return DENIED;
	return allowed(found);
}

/** What `principal` (a person or an agent) gets in `workspace`, live. */
function givesOf(workspace: string, principal: P4Principal, self: AdmitSelf): Watchable<Answers> {
	return self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
}

/**
 * A caller's answer for a thing of `contract`, if it admits them: denied when there is none or it is of another kind
 * (an id held under the wrong contract), catching up while it was read at another version of the kind (its plugin
 * just reloaded: the names would mean something else).
 */
function admissible(
	answer: Answer | undefined,
	contract: Contract,
):
	| { readonly kind: "answer"; readonly answer: Answer }
	| { readonly kind: "denied"; readonly decision: Admission<never> } {
	if (answer === undefined || answer.kind !== contract.name) return { kind: "denied", decision: DENIED };
	if (answer.version !== contract.version) return { kind: "denied", decision: CATCHING_UP };
	return { kind: "answer", answer };
}

/**
 * Whether family `family`'s member `familyMember` is installed now for a thing whose config was written at the member's
 * version `memberVersion`: `installed` when the server's registry has it at that version or newer; `absent` when it
 * has none; `newer` when the thing's version is newer than its code's (a downgrade: it fails closed, target §7, and
 * is reported).
 */
function installedNow(
	table: FamilyMembersTable,
	family: string,
	familyMember: string,
	memberVersion: number,
): "installed" | "absent" | "newer" {
	const entry = table.get(family)?.get(familyMember)?.value;
	if (entry === undefined) return "absent";
	return memberVersion <= memberVersionOf(entry) ? "installed" : "newer";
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
