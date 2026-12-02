// A workspace kind's requirements (target §8): what its `making` names as still holding at the make's commit, checked
// in that commit's check (`tx.check`) after the caller's permission, for every caller (server code included: they are
// the workspace kind's own). Problem: `making` resolves the session's start machine and awaits; meanwhile the maker
// may lose Use there, and the session must not be made on a machine its maker can no longer use. An `answer`
// requirement asks the access rules for the answer `caller` gets for `thing` in `workspace` at the commit (and `tick`
// in it, the closure the answers carry, when named); `"agents"` asks for the Agents party's, as Who may's Agents line
// shows it (withholding and the veto applied). Any failure refuses the make (`forbidden`, `requirementLost`).

import { forbidden } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Asker } from "./callers.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * What must still hold at a workspace make's commit (target §8): `caller` (or the Agents party) gets an answer for
 * `thing` in `workspace`, with `tick` in it when named. A tagged union: the `model` case comes with ERNDL-1260.
 */
export type Requirement = {
	readonly kind: "answer";
	readonly workspace: string;
	readonly thing: string;
	readonly caller: Caller | "agents";
	readonly tick?: string;
};

/** The Agents party as the access rules ask for it. */
const THE_AGENTS: Asker = { kind: "agents" };

/** Throws (`forbidden`, `requirementLost`) at the first of `requires` that doesn't hold in `asks` (the commit's step). */
export function checkRequirements(asks: Asks, requires: readonly Requirement[]): void {
	for (const requirement of requires) {
		switch (requirement.kind) {
			case "answer":
				if (!answered(asks, requirement)) throw requirementLost(requirement);
				break;
		}
	}
}

/** Whether `requirement`'s caller gets an answer for its thing there, with its tick when named. */
function answered(asks: Asks, { workspace, thing, caller, tick }: Requirement): boolean {
	const answer = asks.answer(workspace, thing, caller === "agents" ? THE_AGENTS : caller);
	return answer !== undefined && (tick === undefined || answer.ticks.includes(tick));
}

/** The refusal of a make whose requirement no longer holds. */
function requirementLost({ workspace, thing, tick }: Requirement): Error {
	const what = tick === undefined ? "an answer" : `"${tick}"`;
	return forbidden(`things: requirement lost: ${what} on ${thing} in ${workspace}`, {
		message: messages.message("requirementLost"),
	});
}
