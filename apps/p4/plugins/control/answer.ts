// The control plugin's answer to `apply` (`ApplyAnswer`, `/v1/server`): each step's hosts for programs, which step
// stopped the apply, the base files that need a restart and whether every base was compared, and the lines `p4 apply`
// prints as they are (`restart needed: <files> (p4 restart applies it)`, `base not compared: <base>: <why>`).

import type { AppliedHost, ApplyAnswer, ApplyResult, RolloutHost } from "@earendil-works/p4/v1/server";

/**
 * `result` as the command `apply` answers it: plain JSON, so its arrays are new ones (a command answers Chord's
 * `JsonValue`, whose arrays are mutable; the result's are readonly).
 */
export function applyAnswer(result: ApplyResult): ApplyAnswer {
	const { comparison } = result;
	return {
		steps: result.steps.map(({ name, hosts }) => ({ name, hosts: hosts.map(applied) })),
		stopped: result.stopped?.step ?? null,
		restartNeeded: [...result.restartNeeded],
		comparison:
			comparison.kind === "compared"
				? { kind: "compared" }
				: { kind: "not_compared", failed: comparison.failed.map(({ base, error }) => ({ base, error })) },
		lines: [
			// One line per host, `<step>  <host>  <outcome>`.
			...result.steps.flatMap(({ name, hosts }) => hosts.map((host) => `${name}  ${lineOf(applied(host))}`)),
			...(result.restartNeeded.length === 0
				? []
				: [`restart needed: ${result.restartNeeded.join(", ")} (p4 restart applies it)`]),
			...(comparison.kind === "compared"
				? []
				: comparison.failed.map(({ base, error }) => `base not compared: ${base}: ${error}`)),
		],
	};
}

/** What the answer says of one host. */
function applied(host: RolloutHost): AppliedHost {
	switch (host.kind) {
		case "reloaded":
			return { kind: "reloaded", host: host.host, failed: host.report.failed.map(({ plugin }) => plugin) };
		case "stopped":
			return { kind: "stopped", host: host.host };
		case "failed":
			return { kind: "failed", host: host.host, error: String(host.error) };
	}
}

/** One host's outcome as `p4 apply` prints it: `<host>  reloaded`, `failed: <plugins>`, `stopped` or the error. */
function lineOf(host: AppliedHost): string {
	switch (host.kind) {
		case "reloaded":
			return `${host.host}  ${host.failed.length === 0 ? "reloaded" : `failed: ${host.failed.join(", ")}`}`;
		case "stopped":
			return `${host.host}  stopped`;
		case "failed":
			return `${host.host}  ${host.error}`;
	}
}
