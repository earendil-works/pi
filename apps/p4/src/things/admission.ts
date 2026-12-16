// The one admission of every kind (`admitThing`) and `Gives`, the caller's answers per workspace from the World.
// A held thing's admission runs no query of its own: it reads its caller's answer from `Gives`, which follows the
// store's World through the handle the store contributes. The thing's name is no part of it: a rename would change the
// admission, and Chord rebuilds an object whose admission changed (its factory again, its holders re-bound, calls not
// committed refused); the object's `name` follows the same sources instead (`thingName`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Contract,
	constant,
	deny,
	type FacetHost,
	type FollowAttachment,
	type KindName,
	type P4Principal,
	type PersonId,
	PI_WORKSPACE,
	type Reference,
	type Static,
	type ThingId,
	ticksOf,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { BLOCK_REASONS, type Block } from "./block.ts";
import { askerOfKey, callerOfKey, callerOfPrincipal, SERVER } from "./callers.ts";
import {
	AccessHandles,
	attachToWorld,
	Gives,
	OnPath,
	RolePersons,
	ThingBlocks,
	type ThingRow,
	ThingsStore,
} from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";
import { bindsServer, blockMessage } from "./policy.ts";
import type { Answer } from "./rules.ts";
import type { Answers } from "./world.ts";

/** What a thing's object is admitted with: its kind's ticks granted, and who calls. */
export type ThingAdmitted = { readonly granted: string[]; readonly caller: Caller };

/** One decision of the admission: `allow` of an admitted value, or a denial. */
type Decision = Admission<ThingAdmitted>;

/**
 * The admission of a kind's object (contract `contract`):
 * - the server is granted every tick of the contract while the thing and the workspace it is held in exist (target
 *   §22: a gone thing's row, or a gone holder workspace's line, denies server code that holds an old reference) and
 *   the policy doesn't block it (`ThingBlocks`; a lock's blocks don't bind server code);
 * - anyone else what their answer for the thing in the workspace gives (through `Gives`, live), or denied with
 *   `notGiven` when they get nothing there or the thing is of another kind (an id held under the wrong contract);
 * - while the index reads the thing at another version of the kind than this contract's (its plugin just reloaded),
 *   the names would mean something else: denied with `catchingUp` until its answer is read anew.
 * A re-derive whose decision is equal to the last (the same ticks and caller: a rename is one) re-admits nobody: Chord
 * compares it.
 */
export function admitThing(contract: Contract) {
	const all = ticksOf(contract).map(({ name }) => name);
	return (
		{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId },
		principal: P4Principal,
		self: AdmitSelf,
	): Watchable<Decision> => {
		if (principal.kind === "server") {
			const store = self.get(ThingsStore, {});
			// A kind's contract is named by its kind (`thingServer` serves it under `Kind.contract`).
			const judged = self.get(ThingBlocks, { thing, kind: contract.name as KindName }).judged;
			return self.derive(
				[serverRow(store, thing, self), holderLine(store, workspace, self), judged],
				([found, holder, { block }]) => {
					if (!holder) return DENIED;
					// The policy binds server code too (but a lock's blocks: target §4, "Policy"); a thing with no live row (an
					// archived one among them) is `gone`, so no restriction is lifted by archiving its workspace.
					if (block !== null && bindsServer(block)) return BLOCKED[block.reason];
					return serverDecision(found, contract, () => allow({ granted: all, caller: SERVER }));
				},
			);
		}
		const caller = callerOfPrincipal(principal);
		return self.derive([givesOf(workspace, principal, self)], ([answers]) => {
			const mine = admissible(answers[thing], contract);
			if (mine.kind === "denied") return mine.decision;
			return allow({ granted: [...mine.answer.ticks], caller });
		});
	};
}

/** The server's admission reads the thing's row (target §22: a gone thing's row denies server code that holds it). */
function serverRow(
	store: Reference<typeof ThingsStore>,
	thing: ThingId,
	self: AdmitSelf,
): Watchable<Static<typeof ThingRow> | undefined> {
	const row = self.liveQuery(store.things.one, { thing }, { first: 1 });
	return self.derive([row], ([{ rows }]) => rows[0]);
}

/**
 * Whether the workspace a server reference is held in still has its line (target §22: once it is gone, its kinds were
 * told and its cleanup ran; a reference held there to a thing that lives on elsewhere starts no call writing for it).
 */
function holderLine(store: Reference<typeof ThingsStore>, workspace: WorkspaceId, self: AdmitSelf): Watchable<boolean> {
	// Pi's alias names no stored line, and Pi is never removed.
	if (workspace === PI_WORKSPACE) return constant(true);
	const line = self.liveQuery(store.workspaces.one, { workspace }, { first: 1 });
	return self.derive([line], ([{ rows }]) => rows.length > 0);
}

/**
 * The server's decision on a thing whose row is `found`: denied once it is gone, or of another kind; else `allowed`.
 */
function serverDecision<A>(
	found: Static<typeof ThingRow> | undefined,
	contract: Contract,
	allowed: (found: Static<typeof ThingRow>) => Admission<A>,
): Admission<A> {
	if (found === undefined || found.kind !== contract.name) return DENIED;
	return allowed(found);
}

/** What `principal` (a person or an agent) gets in `workspace`, live. */
function givesOf(workspace: WorkspaceId, principal: P4Principal, self: AdmitSelf): Watchable<Answers> {
	return self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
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

/** The denial of a caller given nothing here: one value, so an unchanged denial is the same decision. */
export const DENIED: Admission<never> = deny("things: nothing given here", messages.message("notGiven"));

/** The denial of server code holding a thing the policy blocks, per reason: one value each (see `admitThing`). */
const BLOCKED = Object.fromEntries(
	BLOCK_REASONS.map((reason) => [reason, deny(`things: blocked by policy (${reason})`, blockMessage({ reason }))]),
) as Readonly<Record<Block["reason"], Admission<never>>>;

/** The denial while the index reads a reloaded kind's grants anew (see `admitThing`). */
const CATCHING_UP: Admission<never> = deny(
	"things: the kind's grants are being read again",
	messages.message("catchingUp"),
);

/**
 * Serves `Gives` on `host` (what a workspace gives one caller), `OnPath` (whether it is on a path to where they are
 * present) and `RolePersons` (the persons with a role), following the World the store contributes.
 */
export function serveGives(host: FacetHost<P4Principal>): void {
	host.serve(OnPath, ({ workspace, callerKey: caller }, self) => {
		const asker = callerOfKey(caller);
		// The server is present wherever a workspace exists: no path is inert for it.
		if (asker.kind === "server") return { onPath: constant(false) };
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		return {
			onPath: self.follow<boolean>((observer, ctx) =>
				attachToWorld(handles, (handle) => handle.onPath(workspace, asker, observer, ctx), ctx),
			) as Watchable<boolean>,
		};
	});
	host.serve(RolePersons, ({ workspace }, self) => {
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		const source = { kind: "rolePersons", workspace, asker: SERVER } as const;
		return {
			persons: self.follow<PersonId[]>((observer, ctx) =>
				attachToWorld(
					handles,
					// The World's value of a `rolePersons` source is `rolePersons`'s: person ids.
					async (handle) =>
						(await handle.value(source, observer, ctx)) as FollowAttachment<PersonId[]> | undefined,
					ctx,
				),
			) as Watchable<PersonId[]>,
		};
	});
	host.serve(Gives, ({ workspace, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended (it failed) ends this one's watchers: the next store's handle attaches again.
		self.retryOn(handles);
		return {
			answers: self.follow<Answers>((observer, ctx) =>
				attachToWorld(handles, (handle) => handle.attach(workspace, askerOfKey(caller), observer, ctx), ctx),
			) as Watchable<Answers>,
		};
	});
}

/**
 * The name of thing `thing` as `principal` holds it, live, from what its admission reads already (the server: the
 * thing's row; anyone else: their answer for it in `Gives`, which a rename patches): `""` once it is gone (the
 * admission denies it then). Made once per object attempt (`thingServer`'s factory): one watchable per object.
 */
export function thingName(
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<string> {
	if (principal.kind === "server")
		return self.derive([serverRow(self.get(ThingsStore, {}), thing, self)], ([found]) => found?.name ?? "");
	return self.derive([givesOf(workspace, principal, self)], ([answers]) => answers[thing]?.name ?? "");
}
