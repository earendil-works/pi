// The person's `SshDraft` on page stand-ins, for the make form's and the Settings part's tests: its run, steps and
// presented keys values the test sets, Pi's key staged anew per call (each staging held until `stage` lets it answer),
// every other call answered by the page stand-ins' `answers`; admitted, or refused with `refused`'s words.

import { allow, constant, deny, type MessageData, ordered } from "@earendil-works/pi-roam/v1";
import {
	type StandIn,
	type StandInList,
	type StandInValue,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PresentedRow, type ShownRun, SshDraft, StepRow } from "../own.ts";

/** A draft the test plays: its values, what it served, and how many keys it staged. */
export type DraftStandIn = {
	readonly serve: StandIn;
	readonly run: StandInValue<ShownRun | null>;
	readonly steps: StandInList<typeof StepRow>;
	readonly presented: StandInList<typeof PresentedRow>;
	readonly staged: () => number;
};

/** The key the stand-in stages at its `n`th call. */
export function keyOf(n: number) {
	return {
		handle: `handle-${n}`,
		publicKey: `ssh-ed25519 KEY${n} pi`,
		type: "ssh-ed25519",
		fingerprint: `SHA256:${n}`,
	};
}

/**
 * A draft whose `stageManagedKey` stages key `n` at its `n`th call once `stage(n)` resolves (at once by default);
 * refused with `refused`'s words when it is given.
 */
export function draftStandIn(
	options: { readonly stage?: (n: number) => Promise<void>; readonly refused?: MessageData } = {},
): DraftStandIn {
	const run = standInValue<ShownRun | null>(null);
	const steps = standInRows("ssh-steps", ordered(StepRow, { key: ["run", "step"], order: ["position"] }), []);
	const presented = standInRows(
		"ssh-presented",
		ordered(PresentedRow, { key: ["run", "key"], order: ["position"] }),
		[],
	);
	let staged = 0;
	const admission = options.refused === undefined ? allow({}) : deny("ssh: refused here", options.refused);
	const serve: StandIn = {
		serve: (host, calls) => {
			steps.serve(host);
			presented.serve(host);
			host.serve(
				SshDraft,
				(params, _principal, _admitted, self) => ({
					run: run.watch(self),
					steps: steps.list(self, "steps").value,
					presented: presented.list(self, "presented").value,
					stagePassword: (args, ctx) =>
						calls.answer({ contract: SshDraft.name, params, method: "stagePassword", args }, ctx),
					stageKey: (args, ctx) =>
						calls.answer({ contract: SshDraft.name, params, method: "stageKey", args }, ctx),
					stageManagedKey: async () => {
						calls.record({ contract: SshDraft.name, params, method: "stageManagedKey", args: undefined });
						const n = ++staged;
						await options.stage?.(n);
						return keyOf(n);
					},
					test: (args, ctx) => calls.answer({ contract: SshDraft.name, params, method: "test", args }, ctx),
				}),
				{ admit: () => constant(admission) },
			);
		},
	};
	return { serve, run, steps, presented, staged: () => staged };
}
