// The control plugin's answer to `apply` (`ApplyAnswer`, `/v1/server`): the apply's record as the base keeps it (the
// record `@earendil-works/p4-control.plugins` shows as `lastApply`), and the lines `p4 apply` prints from it: one per
// host (`<step> <host> <outcome>`) with each failure's lines indented below it, the step that stopped the apply, the
// base files that need a restart (`restart needed: <files> (p4 restart applies it)`) and each base not compared (`base
// not compared: <base>: <why>`).

import type { AppliedHost, ApplyRecord } from "@earendil-works/p4/v1";
import type { ApplyAnswer } from "@earendil-works/p4/v1/server";

/** `record` with the lines `p4 apply` prints. */
export function applyAnswer(record: ApplyRecord): ApplyAnswer {
	const { comparison, restartNeeded, stopped } = record;
	return {
		...record,
		lines: [
			...record.steps.flatMap(({ name, hosts }) => hosts.flatMap((host) => linesOf(name, host))),
			...(stopped === null ? [] : [`stopped at its ${stopped.step} step`, ...indented(stopped.lines)]),
			...(restartNeeded.length === 0 ? [] : [`restart needed: ${restartNeeded.join(", ")} (p4 restart applies it)`]),
			...(comparison.kind === "compared"
				? []
				: comparison.failed.map(({ base, error }) => `base not compared: ${base}: ${error}`)),
		],
	};
}

/** One host's lines: `<step>  <host>  <outcome>`, then what failed there, indented. */
function linesOf(step: string, host: AppliedHost): string[] {
	const first = `${step}  ${host.host}`;
	switch (host.kind) {
		case "reloaded":
			if (host.failed.length === 0) return [`${first}  reloaded`];
			return [
				`${first}  failed: ${host.failed.map(({ plugin }) => plugin).join(", ")}`,
				...host.failed.flatMap(({ lines }) => indented(lines)),
			];
		case "stopped":
			return [`${first}  stopped`];
		case "failed":
			return [`${first}  failed`, ...indented(host.lines)];
	}
}

/** `lines`, each indented under the line it belongs to. */
function indented(lines: readonly string[]): string[] {
	return lines.map((line) => `    ${line}`);
}
