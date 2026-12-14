// The one rule of how plugins stand on the owner's Plugins page and chip (target §21, "Plugins"), on the server: a
// plugin failing now is one some running host reports (its current report: a host that stopped reports nothing);
// failed wins over changed; the chip says, the first that applies, "Apply failed", "Restart needed" (base files
// changed: only a restart loads them), "n plugins changed" (changed or needing install, each once), else nothing.

import type { HostFailures, PluginMarks, PluginPath, PluginRow, RunningHost } from "@earendil-works/p4/v1";
import type { FailingPlugin, ListedPlugin, PluginState, PluginsStatus } from "./contract.ts";

/** The plugins failing now on some host that runs. */
export function failingPlugins(failures: readonly HostFailures[]): ReadonlySet<PluginPath> {
	const failing = new Set<PluginPath>();
	for (const { failed } of failures) for (const { plugin } of failed) failing.add(plugin);
	return failing;
}

/**
 * Plugin `plugin`'s state, the first that applies: needs install (`marks.install`); failed (`failing`, from
 * `failingPlugins`), `changedSince` when it is also dirty; changed (`marks.dirty`); loaded.
 */
export function pluginState(plugin: PluginPath, marks: PluginMarks, failing: ReadonlySet<PluginPath>): PluginState {
	if (marks.install.includes(plugin)) return NEEDS_INSTALL;
	const dirty = marks.dirty.includes(plugin);
	if (failing.has(plugin)) return dirty ? FAILED_CHANGED : FAILED;
	return dirty ? CHANGED : LOADED;
}

// One object per state, so a row whose state stays keeps its value.
const NEEDS_INSTALL: PluginState = { kind: "needs_install" };
const FAILED: PluginState = { kind: "failed", changedSince: false };
const FAILED_CHANGED: PluginState = { kind: "failed", changedSince: true };
const CHANGED: PluginState = { kind: "changed" };
const LOADED: PluginState = { kind: "loaded" };

/** The discovered plugins as the page lists them, each with its state, by name. */
export function listedPlugins(
	rows: readonly PluginRow[],
	marks: PluginMarks,
	failures: readonly HostFailures[],
): ListedPlugin[] {
	const failing = failingPlugins(failures);
	return rows
		.map((row) => ({ ...row, state: pluginState(row.plugin, marks, failing) }))
		.sort((a, b) => compare(a.plugin, b.plugin));
}

/** Each plugin failing now on each running host, with its lines there, by plugin then host. */
export function failingRows(failures: readonly HostFailures[]): FailingPlugin[] {
	const rows: FailingPlugin[] = [];
	for (const { host, failed } of failures)
		for (const { plugin, lines } of failed) rows.push({ plugin, hostKey: hostKeyOf(host), host, lines: [...lines] });
	return rows.sort((a, b) => compare(a.plugin, b.plugin) || compare(a.hostKey, b.hostKey));
}

/** A running host's key among the hosts. */
export function hostKeyOf(host: RunningHost): string {
	return host.kind === "session" ? `session:${host.session}` : host.kind;
}

/** `a` against `b` by UTF-16 code unit, as Chord orders keys. */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** What the chip says over the marks and each running host's failures now (see the file's head). */
export function pluginsStatus(marks: PluginMarks, failures: readonly HostFailures[]): PluginsStatus {
	if (failingPlugins(failures).size > 0) return STATUS_FAILED;
	if (marks.base.length > 0) return STATUS_RESTART;
	const changed = new Set([...marks.dirty, ...marks.install]).size;
	return changed > 0 ? { kind: "changed", count: changed } : STATUS_NONE;
}

// One object per status without data.
const STATUS_FAILED: PluginsStatus = { kind: "failed" };
const STATUS_RESTART: PluginsStatus = { kind: "restart" };
const STATUS_NONE: PluginsStatus = { kind: "none" };
