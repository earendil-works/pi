// A thing for one call on a session's worker (target §6, `getThing`): a kind's tool opens what it acts on by id, as the
// session's agents, for its call scope only (the references go with the scope; nothing stays held). It is opened
// through the session, where it lives in it or comes down to it (rule (c): through the session never below the rung at
// its place), else at its place (`ThingPlace`), where the agents' role there holds. The things layer's no-access denial
// (`notGiven`) at a step goes on to the next; every other failure (`catchingUp`, a broken binding, a deadline, the
// transport, a cancellation) is thrown as it came. Unreachable is one refusal whatever the cause (gone, of another
// kind, no role where it is, hidden in the session and no role at its place), naming no place: no existence oracle.
//
// Cost: a thing the holding already holds shares its wire hold; one in or coming down to the session, one round trip;
// one elsewhere, three (the first denial, `ThingPlace`, the hold). Known limit: a thing coming down to a third place
// where the agents have a role is not opened there by id (`ThingPlace` names only its place): tools that know their
// place open it there.

import {
	agentKind,
	agentTool,
	type Ctx,
	forbidden,
	isChordError,
	type MessageData,
	type P4Principal,
	type Reference,
	type TickName,
	type WithTicks,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { workspaceOfSession } from "./contract.ts";
import type { AnyKind, IdOf } from "./kind.ts";
import { messages } from "./messages.ts";
import { ThingPlace } from "./thing-place.ts";
import { Workspace } from "./workspace.ts";

/**
 * A thing of `Kind` for this call scope, as the session's agents: opened through the session, else at its place
 * (`ThingPlace`). Refused (`notReachable`) when neither admits it; any failure but the things layer's no-access denial
 * thrown as it came. Worker only: `ctx` is a session worker's call scope (`chord`); any other principal throws.
 */
export async function getThing<K extends AnyKind>(
	Kind: K,
	thing: IdOf<K>,
	ctx: Ctx<P4Principal>,
): Promise<Reference<K["contract"]>> {
	const { principal } = ctx;
	if (principal?.kind !== "worker") throw new Error(`getThing ${Kind.name}: a session worker's call scope only`);
	// TypeScript doesn't resolve the reference of a generic kind's contract: it is `K["contract"]`'s.
	const open = (workspace: WorkspaceId) =>
		ctx.get(Kind.contract, { workspace, thing }) as Promise<Reference<K["contract"]>>;
	const through = await unlessNotGiven(open(workspaceOfSession(principal.session)));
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
	ctx: Ctx<P4Principal>,
): Promise<WithTicks<K["contract"], [T]>> {
	const ref = await getThing(Kind, thing, ctx);
	const granted = withTicks(ref, tick);
	// Every reference has `granted`, which TypeScript can't see of a generic kind's contract's reference.
	if (granted === undefined) throw mayNot(thing, tick, (ref as { readonly granted: ReadonlySet<string> }).granted);
	return granted;
}

/** The refusal of a tool that needs tick `tick` on `thing`, opened with `granted` (see `getThingWith`). */
function mayNot(thing: string, tick: string, granted: ReadonlySet<string>): Error {
	const may = granted.has("read") ? `you may read ${thing} but not ${tick} it` : `you may not ${tick} ${thing}`;
	return forbidden(`${may} (ask a person for a role there)`);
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
