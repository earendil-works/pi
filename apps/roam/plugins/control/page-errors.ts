// The errors people's pages hit (`ServerRuntime.plugins.pageErrors`) as the agents read them, on the server: the errors
// tool's answer, each plugin by its declared name and the newest first, and an apply's word of the plugins it touched
// that have some at its answer; read once per call from the base's view. Their lines: `page-error-lines.ts`.

import type { Context, PageError, PluginName, PluginPath } from "@earendil-works/pi-roam/v1";
import type { PluginRows, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { AgentPageError, AgentPageErrors, AppliedPageErrors } from "./agent-contract.ts";
import type { Named } from "./answer.ts";
import { now } from "./plugin-list.ts";

/** The errors pages hit, the newest first; only `plugin`'s (its declared name) when given. */
export async function agentPageErrors(
	runtime: ServerRuntime,
	plugin: PluginName | undefined,
	context: Context,
): Promise<AgentPageErrors> {
	const { errors, dropped } = await now(runtime.plugins.pageErrors, context);
	const rows = runtime.plugins.rows();
	const shown = [...errors].reverse().map((error) => agentError(error, rows));
	return { errors: plugin === undefined ? shown : shown.filter((error) => error.plugin === plugin), dropped };
}

/**
 * Of `touched` (Chord names: the plugins an apply added, changed or removed), those with errors pages hit now, each
 * named by `named` (as the record's lines name it) with how many.
 */
export async function appliedPageErrors(
	runtime: ServerRuntime,
	touched: readonly string[],
	named: Named,
	context: Context,
): Promise<AppliedPageErrors> {
	const { errors } = await now(runtime.plugins.pageErrors, context);
	const counts = new Map<string, number>();
	for (const { plugin } of errors) if (plugin !== null) counts.set(plugin, (counts.get(plugin) ?? 0) + 1);
	return touched.flatMap((plugin) => {
		const count = counts.get(plugin);
		return count === undefined ? [] : [{ plugin: named(plugin), errors: count }];
	});
}

/** An error as the agents read it: its plugin by its declared name (its Chord name where it has none). */
function agentError(error: PageError, rows: PluginRows): AgentPageError {
	const { id: _id, plugin, ...rest } = error;
	// The base keeps plugins by their Chord names: one enters the agents' words here.
	const name = plugin === null ? null : (rows.byPath(plugin as PluginPath)?.manifest?.name ?? plugin);
	return { plugin: name, ...rest };
}
