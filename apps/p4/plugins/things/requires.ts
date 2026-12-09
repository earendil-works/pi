// A workspace kind's requirements (target §8): what its `making` names as still holding at the make's commit, checked
// in that commit's check (`tx.check`) after the caller's permission, for every caller (server code included: they are
// the workspace kind's own). Problem: `making` resolves the session's start machine and awaits; meanwhile the maker may
// lose Use there, and the session must not be made on a machine its maker can no longer use. An `answer` requirement
// asks the access rules for the answer `caller` gets for `thing` in `workspace` at the commit (and `tick` in it, the
// closure the answers carry, when named); `"agents"` asks for a new session's own agents' answer there (their rung
// there, a None row for them or a hide on the way applied). Any failure refuses the make (`forbidden`,
// `requirementLost`). A `model` requirement (ERNDL-1260) asks whether a new session's agents in `workspace` are still
// offered `model`: checked just before the commit (it waits for the providers' list there, `NewSessionModels`, which no
// commit can read), refusing the make `forbidden` (`modelNotOffered`) unless its model provider is listed and offers
// the model; its thinking level is not checked (the harness clamps it at use).

import { type Context, forbidden, type ModelChoice, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * What must still hold at a workspace make's commit (target §8): `caller` (or `agents`: the new session's own agents)
 * gets an answer for
 * `thing` in `workspace`, with `tick` in it when named (`answer`); a new session's agents in `workspace` are offered
 * `model` (`model`, just before the commit).
 */
export type Requirement =
	| {
			readonly kind: "answer";
			readonly workspace: WorkspaceId;
			readonly thing: ThingId;
			readonly caller: Caller | "agents";
			readonly tick?: string;
	  }
	| { readonly kind: "model"; readonly workspace: WorkspaceId; readonly model: ModelChoice };

/** An `answer` requirement. */
type AnswerRequirement = Extract<Requirement, { readonly kind: "answer" }>;

/** Whether a new session's agents in `workspace` are offered `model` now (as the server; it waits for the list). */
export type ModelOffered = (workspace: WorkspaceId, model: ModelChoice, context: Context) => Promise<boolean>;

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
			case "model":
				// Checked just before the commit (`checkModels`).
				break;
		}
	}
}

/**
 * Throws (`forbidden`, `modelNotOffered`) at the first `model` requirement of `requires` that `offered` denies; runs
 * after `making` awaited, just before the make's commit.
 */
export async function checkModels(
	requires: readonly Requirement[],
	offered: ModelOffered,
	context: Context,
): Promise<void> {
	for (const requirement of requires) {
		if (requirement.kind !== "model") continue;
		const { workspace, model } = requirement;
		if (!(await offered(workspace, model, context))) {
			throw forbidden(`things: model ${model.model} of ${model.provider} is not offered in ${workspace}`, {
				message: messages.message("modelNotOffered"),
			});
		}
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
