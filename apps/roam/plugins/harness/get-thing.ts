// A thing for one call on a session's worker (target §6, `getThing`), opened by id as the session's agents.
// Its references go with the call scope; nothing stays held. Opened through the session where it lives in or comes
// down to it (never below the rung at its place), else at its place (`ThingPlace`), where the agents' role there holds.
// Only the no-access denial (`notGiven`) at a step goes on to the next; every other failure is thrown as it came.
// Unreachable is one refusal whatever the cause, naming no place: no existence oracle.
//
// Cost: a thing the holding already holds shares its wire hold; one in or coming down to the session, one round trip;
// one elsewhere, three (the first denial, `ThingPlace`, the hold). Known limit: a thing coming down to a third place
// where the agents have a role is not opened there by id (`ThingPlace` names only its place): tools that know their
// place open it there.

import {
	type AnyKind,
	agentKind,
	agentTool,
	type Ctx,
	forbidden,
	type IdOf,
	isChordError,
	type MessageData,
	thingsMessages as messages,
	type PiRoamPrincipal,
	type Reference,
	ThingPlace,
	type TickName,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ROLE_FIX } from "./role-fix.ts";

/**
 * A thing of `Kind` for this call scope, as the session's agents: opened through the session, else at its place
 * (`ThingPlace`). Refused (`notReachable`) when neither admits it; any failure but the things layer's no-access denial
 * thrown as it came. Worker only: `ctx` is a session worker's call scope (`chord`); any other principal throws.
 */
export async function getThing<K extends AnyKind>(
	Kind: K,
	thing: IdOf<K>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Reference<K["contract"]>> {
	const { principal } = ctx;
	if (principal?.kind !== "worker") throw new Error(`getThing ${Kind.name}: a session worker's call scope only`);
	// TypeScript doesn't resolve the reference of a generic kind's contract: it is `K["contract"]`'s.
	const open = (workspace: WorkspaceId) =>
		ctx.get(Kind.contract, { workspace, thing }) as Promise<Reference<K["contract"]>>;
	const through = await unlessNotGiven(open(principal.session));
	if (through !== undefined) return through;
	const place = await unlessNotGiven(ctx.get(ThingPlace, { thing }));
	const at = place === undefined ? undefined : await unlessNotGiven(open(place.workspace.value));
	if (at !== undefined) return at;
	throw forbidden(
		`${thing} is no ${agentKind(Kind.name)} you can reach: it is gone, of another kind, or you have no role ` +
			`where it is (${agentTool(Workspace.name, "things")} lists what you can reach here and above; ` +
			`${agentTool(Workspace.name, "workspaces")} where you have a role).`,
		{ message: messages.message("notReachable") },
	);
}

/**
 * A thing of `Kind` for this call scope (`getThing`) with tick `tick` granted there, typed with what it gives; else
 * refused with what the agents may do with it now (read it, or nothing) and the fix. What every kind tool acting on a
 * thing opens it with.
 */
export async function getThingWith<K extends AnyKind, const T extends TickName<K["contract"]>>(
	Kind: K,
	thing: IdOf<K>,
	tick: T,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<WithTicks<K["contract"], [T]>> {
	const ref = await getThing(Kind, thing, ctx);
	const granted = withTicks(ref, tick);
	if (granted === undefined) {
		// A tick for people only is given agents by no role or elevation.
		const fix = Kind.info.for[tick] === "people" ? "people only" : ROLE_FIX;
		// Every reference has `granted`, which TypeScript can't see of a generic kind's contract's reference.
		throw mayNot(thing, tick, (ref as { readonly granted: ReadonlySet<string> }).granted, fix);
	}
	return granted;
}

/** The refusal of a tool that needs tick `tick` on `thing`, opened with `granted` (see `getThingWith`), and its `fix`. */
function mayNot(thing: string, tick: string, granted: ReadonlySet<string>, fix: string): Error {
	const may = granted.has("read") ? `you may read ${thing} but not ${tick} it` : `you may not ${tick} ${thing}`;
	return forbidden(`${may} (${fix})`);
}

/**
 * The refusal of a thing the agents can't reach living at `at` (none: at a place they can reach): one for every case
 * (gone, unseen, living elsewhere, from above), naming no place beyond the ids they gave; the tools taking a thing at a
 * place (`move`, `remove`, `rename`) refuse alike.
 */
export function notLivingAt(thing: string, at: WorkspaceId | undefined): Error {
	const where = at === undefined ? "at a place" : `in ${at}`;
	return forbidden(
		`${thing} is no thing living ${where} that you can reach (${agentTool(Workspace.name, "things")} lists what ` +
			'lives at a place: a row with `from: "here"`)',
		{ message: messages.message("notReachable") },
	);
}

/** What `held` answers, or `undefined` for the things layer's no-access denial; every other failure thrown. */
export async function unlessNotGiven<T>(held: Promise<T>): Promise<T | undefined> {
	try {
		return await held;
	} catch (error) {
		if (isNotGiven(error)) return undefined;
		throw error;
	}
}

/** Whether `error` is the things layer's no-access denial: `forbidden` with its message `notGiven`. */
function isNotGiven(error: unknown): boolean {
	if (!isChordError(error) || error.code !== "forbidden") return false;
	// A denial's details carry the message the person sees (Chord's `deny`).
	const message = (error.details as { readonly message?: MessageData } | undefined)?.message;
	return message?.namespace === messages.namespace && message.key === "notGiven";
}
