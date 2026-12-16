// The control plugin's answers: to `apply` (`ApplyAnswer`, `/v1/server`), the apply's record and its lines, a record's
// one text (what `p4 apply` prints and the agents' apply tool's text); to `config` and `config-check` (the report, or
// a failure's own words: no error's text crosses the socket); and the agents' restart tool's text.

import {
	type AppliedHost,
	type ApplyRecord,
	type Context,
	type JsonValue,
	reportError,
	type Static,
} from "@earendil-works/p4/v1";
import type { ApplyAnswer, ConfigCheck } from "@earendil-works/p4/v1/server";
import type { FailedStart } from "./agent-contract.ts";

/** What a restart needs first: it refuses a checkout the server would not start on (`ServerRuntime.startCheck`). */
const RESTART_READY = "once the checkout is installed and built";

/** `record` with its lines, a restart needed naming `restartBy` as what applies it (`p4 restart`, a tool's name). */
export function applyAnswer(record: ApplyRecord, restartBy: string): ApplyAnswer {
	const { comparison, restartNeeded, stopped } = record;
	return {
		...record,
		lines: [
			...record.steps.flatMap(({ name, hosts }) => hosts.flatMap((host) => linesOf(name, host))),
			...(stopped === null ? [] : [`stopped at its ${stopped.step} step`, ...indented(stopped.lines)]),
			...(restartNeeded.length === 0
				? []
				: [`restart needed: ${restartNeeded.join(", ")} (${restartBy} applies it ${RESTART_READY})`]),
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

/**
 * What the restart tool answers once the server restarted: so, and the starts that died before it served (`failed`,
 * which its supervisor followed with another), with the server's `log` that says why.
 */
export function restartedText(failed: readonly Static<typeof FailedStart>[], log: string): string {
	if (failed.length === 0) return "The server restarted; your run goes on.";
	const starts = failed.length === 1 ? "1 start" : `${failed.length} starts`;
	const exits = failed.map(({ at, exit }) => `${exit} at ${new Date(at).toISOString()}`).join(", ");
	return (
		`The server restarted, but ${starts} died before it served (${exits}) and its supervisor started it again; ` +
		`the server's log says why: ${log}. Your run goes on.`
	);
}

/**
 * The answer of `config` or `config-check`: the report `report` gives (as JSON), or, when it fails, a failure's own
 * words; the error itself only to the log (an error's text may quote a file).
 */
export async function configAnswer(report: () => Promise<ConfigCheck>, context: Context): Promise<JsonValue> {
	try {
		const { files, checked } = await report();
		// A report is JSON by its schema (`ConfigFileReport`); its optional fields' `undefined` is TypeScript's alone.
		return { files: [...files], checked } as JsonValue;
	} catch (error) {
		reportError("control: the config report failed", error, context);
		return { kind: "failed", text: "config: the report failed; see the log" };
	}
}
