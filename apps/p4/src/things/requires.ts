// A workspace kind's requirements (target §8): what its `making` names as still holding at the make's commit, checked
// in that commit's check (`tx.check`) after the caller's permission, for every caller (server code included: they are
// the workspace kind's own). Problem: `making` resolves the session's start machine and awaits; meanwhile the maker may
// lose Use there, and the session must not be made on a machine its maker can no longer use. An `answer` requirement
// asks the access rules for the answer `caller` gets for `thing` in `workspace` at the commit (and `tick` in it, the
// closure the answers carry, when named); `"agents"` asks for a new session's own agents' answer there (their rung
// there, a None row for them or a hide on the way applied). Any failure refuses the make (`forbidden`,
// `requirementLost`). A `check` requirement is the workspace kind's own question about what no commit can read (the
// sessions plugin's: whether a new session's agents there are still offered its model): run as the server just before
// the commit, after `making` awaited; it refuses the make by throwing its own error.

import {
	type Context,
	type Ctx,
	forbidden,
	type P4Principal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * What must still hold at a workspace make's commit (target §8): `caller` (or `agents`: the new session's own agents)
 * gets an answer for
 * `thing` in `workspace`, with `tick` in it when named (`answer`); `check` holds: it resolves, as the server, just
 * before the commit (`check`; a throw refuses the make with its error).
 */
export type Requirement =
	| {
			readonly kind: "answer";
			readonly workspace: WorkspaceId;
			readonly thing: ThingId;
			readonly caller: Caller | "agents";
			readonly tick?: string;
	  }
	| { readonly kind: "check"; readonly check: (context: Ctx<P4Principal>) => Promise<void> };

/** An `answer` requirement. */
type AnswerRequirement = Extract<Requirement, { readonly kind: "answer" }>;

/** Runs `fn` on the server's host as the server, bounded by `context`. */
export type AsServer = (fn: (ctx: Ctx<P4Principal>) => Promise<void>, context: Context) => Promise<void>;

/**
 * Throws (`forbidden`, `requirementLost`) at the first of `requires` that doesn't hold in `asks` (the commit's
 * step).
 */
export function checkRequirements(asks: Asks, requires: readonly Requirement[]): void {
	for (const requirement of requires) {
		switch (requirement.kind) {
			case "answer":
				if (!answered(asks, requirement)) throw requirementLost(requirement);
				break;
			case "check":
				// Run just before the commit (`runChecks`).
				break;
		}
	}
}

/**
 * Runs the `check` requirements of `requires` in order, each as the server (`asServer`): the first that throws refuses
 * the make with its error. Runs after `making` awaited, just before the make's commit.
 */
export async function runChecks(requires: readonly Requirement[], asServer: AsServer, context: Context): Promise<void> {
	for (const requirement of requires) {
		if (requirement.kind === "check") await asServer(requirement.check, context);
	}
}

/**
 * Whether `requirement`'s caller gets an answer for its thing there, with its tick when named (`agents`: the new
 * session's own agents, `AccessRules.newAgentsTicks`).
 */
function answered(asks: Asks, { workspace, thing, caller, tick }: AnswerRequirement): boolean {
	const ticks =
		caller === "agents" ? asks.newAgentsTicks(workspace, thing) : asks.answer(workspace, thing, caller)?.ticks;
	return ticks !== undefined && ticks.length > 0 && (tick === undefined || ticks.includes(tick));
}

/** The refusal of a make whose requirement no longer holds. */
function requirementLost({ workspace, thing, tick }: AnswerRequirement): Error {
	const what = tick === undefined ? "an answer" : `"${tick}"`;
	return forbidden(`things: requirement lost: ${what} on ${thing} in ${workspace}`, {
		message: messages.message("requirementLost"),
	});
}
