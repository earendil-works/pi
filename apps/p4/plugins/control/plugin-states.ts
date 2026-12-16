// How plugins stand on the owner's Plugins page and chip (target §21, "Plugins"): the one rule, on the server.
// A folder the selection refused is refused, or refused but still running while a host kind still runs its folder; a
// folder shadowed by the Pi's own copy of its name is shadowed, before anything borrows its winner's marks and failures
// (the two share a Chord name). A chosen plugin is off but not removed everywhere yet while a committed switch still owes
// its removal, off when its switch is off, on but not running everywhere yet while a switch still owes its start.
// Otherwise a plugin fails now only while a running host reports it (a host that stopped reports nothing); failed wins
// over changed. "Restart needed" means base files changed: only a restart loads them.

import type { HostFailures, PluginMarks, PluginPath, PluginRow, RunningHost } from "@earendil-works/p4/v1";
import type { AppliedIdentity, OwedState } from "@earendil-works/p4/v1/server";
import type { FailingPlugin, PluginEntry, PluginEntryState, PluginState, PluginsStatus } from "./contract.ts";

/**
 * What a row's state is worked out from: the marks, each running host's failures, which folder each kind runs, what
 * committed switches still owe.
 */
export type EntryInputs = {
	readonly marks: PluginMarks;
	readonly failures: readonly HostFailures[];
	readonly applied: AppliedIdentity;
	readonly owed: OwedState;
};

/** A row's state by the one rule the Plugins page's rows use (see the file's head). */
export function entryState(row: PluginRow, inputs: EntryInputs): PluginEntryState {
	return stateOf(row, inputs, failingPlugins(inputs.failures), recordedFolders(inputs.applied));
}

/** The rows as the page lists them, each with its state, by Chord name then root. */
export function entryRows(rows: readonly PluginRow[], inputs: EntryInputs): PluginEntry[] {
	const failing = failingPlugins(inputs.failures);
	const recorded = recordedFolders(inputs.applied);
	const off = new Set<string>();
	for (const row of rows)
		if (row.verdict.kind === "chosen" && row.manifest !== null && switchedOff(row)) off.add(row.manifest.name);
	return rows
		.map((row) => entryOf(row, stateOf(row, inputs, failing, recorded), off))
		.sort((a, b) => compare(a.plugin, b.plugin) || compare(a.root, b.root));
}

/** `row`'s state over the failing plugins and the folders some kind runs (see the file's head). */
function stateOf(
	row: PluginRow,
	inputs: EntryInputs,
	failing: ReadonlySet<PluginPath>,
	recorded: ReadonlySet<string>,
): PluginEntryState {
	switch (row.verdict.kind) {
		case "refused":
			return {
				kind: recorded.has(folderKey(row.root, row.dir)) ? "refused_running" : "refused",
				reason: row.verdict.reason,
			};
		case "shadowed":
			return { kind: "shadowed", by: row.verdict.by };
		case "chosen": {
			const owed = row.manifest === null ? undefined : inputs.owed.plugins[row.manifest.name];
			if (owed === "off") return OFF_PENDING;
			if (switchedOff(row)) return OFF;
			if (owed === "on") return ON_PENDING;
			return pluginState(row.plugin, inputs.marks, failing);
		}
	}
}

// One object per state without data, so a row whose state stays keeps its value.
const OFF: PluginEntryState = { kind: "off" };
const OFF_PENDING: PluginEntryState = { kind: "off_pending" };
const ON_PENDING: PluginEntryState = { kind: "on_pending" };

/** Whether `row`'s switch is off (a required plugin has none to turn). */
export function switchedOff(row: PluginRow): boolean {
	return row.switch !== null && row.switch.kind !== "required" && !row.switch.on;
}

/** The folders some host kind runs, each as `folderKey`. */
function recordedFolders(applied: AppliedIdentity): ReadonlySet<string> {
	const folders = new Set<string>();
	for (const kind of Object.values(applied.kinds)) for (const { root, dir } of kind) folders.add(folderKey(root, dir));
	return folders;
}

/** A folder as one key: its root's and its own real path. */
function folderKey(root: string, dir: string): string {
	return `${root}\0${dir}`;
}

/**
 * `row` as the page lists it, in `state`: its manifest's display fields, how many warnings, how many of its
 * requirements are among the plugins switched `off`, its switch.
 */
function entryOf(row: PluginRow, state: PluginEntryState, off: ReadonlySet<string>): PluginEntry {
	const { manifest } = row;
	return {
		plugin: row.plugin,
		root: row.root,
		origin: row.origin,
		rootRequired: row.rootRequired,
		manifest:
			manifest === null
				? null
				: {
						name: manifest.name,
						version: manifest.version,
						title: manifest.title,
						description: manifest.description,
						icon: manifest.icon,
					},
		warnings: row.warnings.length,
		needs: manifest === null ? 0 : manifest.requires.filter((name) => off.has(name)).length,
		state,
		switch: row.switch,
	};
}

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
	const failed = failingPlugins(failures).size;
	if (failed > 0) return { kind: "failed", count: failed };
	if (marks.base.length > 0) return STATUS_RESTART;
	const changed = new Set([...marks.dirty, ...marks.install]).size;
	return changed > 0 ? { kind: "changed", count: changed } : STATUS_NONE;
}

// One object per status without data.
const STATUS_RESTART: PluginsStatus = { kind: "restart" };
const STATUS_NONE: PluginsStatus = { kind: "none" };
