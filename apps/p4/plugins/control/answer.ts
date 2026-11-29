// The control plugin's answer to `apply` (`ApplyAnswer`, `/v1/server`): each step's hosts for programs, which step
// stopped the apply, and the lines `p4 apply` prints as they are.

import type { AppliedHost, ApplyAnswer, RolloutHost, RolloutResult } from "@earendil-works/p4/v1/server";

/** `result` as the command `apply` answers it. */
export function applyAnswer(result: RolloutResult): ApplyAnswer {
	return {
		steps: result.steps.map(({ name, hosts }) => ({ name, hosts: hosts.map(applied) })),
		stopped: result.stopped?.step ?? null,
		// One line per host, `<step>  <host>  <outcome>`.
		lines: result.steps.flatMap(({ name, hosts }) => hosts.map((host) => `${name}  ${lineOf(host)}`)),
	};
}

/** What the answer says of one host. */
function applied(host: RolloutHost): AppliedHost {
	switch (host.kind) {
		case "reloaded":
			return { host: host.host, failed: host.report.failed.map(({ plugin }) => plugin) };
		case "stopped":
			return { host: host.host, stopped: true };
		case "failed":
			return { host: host.host, error: String(host.error) };
	}
}

/** One host's outcome as `p4 apply` prints it: `<host>  reloaded`, `failed: <plugins>`, `stopped` or the error. */
function lineOf(host: RolloutHost): string {
	switch (host.kind) {
		case "reloaded": {
			const failed = host.report.failed.map(({ plugin }) => plugin);
			return `${host.host}  ${failed.length === 0 ? "reloaded" : `failed: ${failed.join(", ")}`}`;
		}
		case "stopped":
			return `${host.host}  stopped`;
		case "failed":
			return `${host.host}  ${String(host.error)}`;
	}
}
