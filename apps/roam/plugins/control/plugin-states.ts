// How plugins stand on the owner's Plugins page and chip (target §21, "Plugins"): the one rule, on the server.
// A folder the selection refused is refused, or refused but still running while a host kind still runs its folder; a
// folder shadowed by the Pi's own copy of its name is shadowed, before anything borrows its winner's marks and failures
// (the two share a Chord name). A chosen plugin's switch is the projection's (what the committed switches and the Pi's
// file set now, whatever is delivered), else its row's. It is off but not removed everywhere yet while a committed
// change still owes its removal, off when that switch is off, on but not running everywhere yet while a change still
// owes its start or a published repository it belongs to (by its Chord name's prefix) is still owed.
// Otherwise a plugin fails now only while a running host reports it (a host that stopped reports nothing); failed wins
// over changed. "Restart needed" means base files changed, or an install only a restart loads (its install top lists
// `chord.external` packages: the marks' `restart`), which an Apply doesn't take.

import {
	type HostFailures,
	manifestFields,
	type PluginMarks,
	type PluginName,
	type PluginNeed,
	type PluginPath,
	type PluginRow,
	type PluginSwitch,
	type PluginsPolicy,
	type RequirementSource,
	type RunningHost,
	switchedOff,
} from "@earendil-works/pi-roam/v1";
import {
	type AppliedIdentity,
	type DiscoveryRows,
	type OwedState,
	type PluginSources,
	type SwitchProjection,
	versionAtLeast,
} from "@earendil-works/pi-roam/v1/server";
import type {
	ApplyChange,
	ApplyWhy,
	FailingPlugin,
	PluginEntry,
	PluginEntryState,
	PluginState,
	PluginsStatus,
} from "./contract.ts";

/**
 * What a row's state is worked out from: the marks, each running host's failures, which folder each kind runs, what
 * committed switches still owe.
 */
export type EntryInputs = {
	readonly marks: PluginMarks;
	readonly failures: readonly HostFailures[];
	readonly applied: AppliedIdentity;
	readonly owed: OwedState;
	readonly projection: SwitchProjection;
	/** Where a row's plugin says those it requires come from (`PluginRows.requiresFrom`); none on a base from before it. */
	readonly requiresFrom?: ((row: PluginRow) => readonly RequirementSource[]) | undefined;
};

/** A row's state by the one rule the Plugins page's rows use (see the file's head). */
export function entryState(row: PluginRow, inputs: EntryInputs): PluginEntryState {
	return stateOf(row, inputs, lookupsOf(inputs));
}

/** `discovery`'s own answer of where a row's plugin says those it requires come from (`EntryInputs.requiresFrom`). */
export function sourcesIn({ requiresFrom = [] }: DiscoveryRows): EntryInputs["requiresFrom"] {
	const sources = new Map(requiresFrom.map(({ plugin, root, from }) => [`${plugin}\0${root}`, from] as const));
	return ({ plugin, root }) => sources.get(`${plugin}\0${root}`) ?? [];
}

/** A row as the one rule judges it: its state, the switch it shows, and what its requirements lack (`needsOf`). */
export type JudgedRow = {
	readonly row: PluginRow;
	readonly state: PluginEntryState;
	readonly switch: PluginSwitch | null;
	readonly needs: PluginNeed[];
};

/**
 * Each of `rows` judged by the one rule (see the file's head), its inputs' lookups made once for them all; `label` names
 * the source a missing requirement comes from.
 */
export function judgedRows(rows: readonly PluginRow[], inputs: EntryInputs, label: SourceLabel = same): JudgedRow[] {
	const lookups = lookupsOf(inputs);
	const shown = new Map<PluginName, Holder>();
	for (const row of rows)
		if (row.verdict.kind === "chosen" && row.manifest !== null)
			shown.set(row.manifest.name, { switch: switchOf(row, lookups), version: row.manifest.version });
	return rows.map((row) => ({
		row,
		state: stateOf(row, inputs, lookups),
		switch: switchOf(row, lookups),
		// A requirement no chosen plugin holds is missing: needed as an off one is.
		needs: needsOf(row, (name) => shown.get(name), label, inputs.requiresFrom?.(row)),
	}));
}

/** The rows as the page lists them, each with its state, by Chord name then root. */
export function entryRows(rows: readonly PluginRow[], inputs: EntryInputs): PluginEntry[] {
	return judgedRows(rows, inputs)
		.map(entryOf)
		.sort((a, b) => compare(a.plugin, b.plugin) || compare(a.root, b.root));
}

/**
 * The inputs as sets, made once for every row: the marks, the plugins failing now, the folders some kind runs, the
 * projection's switches by name, the owed repositories.
 */
type Lookups = {
	readonly dirty: ReadonlySet<string>;
	readonly install: ReadonlySet<string>;
	readonly restart: ReadonlySet<string>;
	readonly failing: ReadonlySet<PluginPath>;
	readonly recorded: ReadonlySet<string>;
	readonly switches: ReadonlyMap<PluginName, PluginSwitch>;
	readonly repositories: readonly string[];
};

/** `inputs`' lookups (see `Lookups`). */
function lookupsOf(inputs: EntryInputs): Lookups {
	const recorded = new Set<string>();
	for (const kind of Object.values(inputs.applied.kinds))
		for (const { plugin, root, dir } of kind) recorded.add(runKey(plugin, root, dir));
	return {
		dirty: new Set(inputs.marks.dirty),
		install: new Set(inputs.marks.install),
		restart: new Set(inputs.marks.restart),
		failing: failingPlugins(inputs.failures),
		recorded,
		switches: new Map(inputs.projection.map(({ plugin, switch: current }) => [plugin, current] as const)),
		repositories: inputs.owed.repositories.map(({ repository }) => repository),
	};
}

/** The switch `row` shows: a chosen plugin's from the projection when it has one, else the row's. */
function switchOf(row: PluginRow, lookups: Lookups): PluginSwitch | null {
	if (row.verdict.kind !== "chosen" || row.manifest === null) return row.switch;
	return lookups.switches.get(row.manifest.name) ?? row.switch;
}

/**
 * A folder as some kind runs it: its Chord name, root and real path (single-file plugins of one root share the root
 * as their folder, told apart by their Chord names).
 */
function runKey(plugin: string, root: string, dir: string): string {
	return `${plugin}\0${root}\0${dir}`;
}

/** `row`'s state over `lookups` (see the file's head). */
function stateOf(row: PluginRow, inputs: EntryInputs, lookups: Lookups): PluginEntryState {
	switch (row.verdict.kind) {
		case "refused":
			return {
				kind: lookups.recorded.has(runKey(row.plugin, row.root, row.dir)) ? "refused_running" : "refused",
				reason: row.verdict.reason,
			};
		case "shadowed":
			return { kind: "shadowed", by: row.verdict.by };
		case "chosen": {
			const owed = row.manifest === null ? undefined : inputs.owed.plugins[row.manifest.name];
			if (owed === "off") return OFF_PENDING;
			if (switchedOff(switchOf(row, lookups))) return OFF;
			const published = lookups.repositories.some(
				(repository) => row.plugin === repository || row.plugin.startsWith(`${repository}/`),
			);
			if (owed === "on" || published) return ON_PENDING;
			return stateIn(row.plugin, lookups);
		}
	}
}

// One object per state without data, so a row whose state stays keeps its value.
const OFF: PluginEntryState = { kind: "off" };
const OFF_PENDING: PluginEntryState = { kind: "off_pending" };
const ON_PENDING: PluginEntryState = { kind: "on_pending" };

/** The chosen plugin of a name: the switch it shows and its version. */
type Holder = { readonly switch: PluginSwitch | null; readonly version: string };

/** How a source request reads to people (the base's label of it). */
export type SourceLabel = (request: string) => string;

/** A request as it is written: for a count, which shows none. */
const same: SourceLabel = (request) => request;

/** The labels `sources` gives requests. */
export function labelOf(sources: PluginSources): SourceLabel {
	return (request) => {
		const read = sources.request(request, undefined);
		return read.kind === "request" ? read.label : request;
	};
}

/**
 * The requirements of `row` that don't run as it needs, in its manifest's order: held by no chosen plugin (`holderOf`
 * answers none: missing), switched off, or older than its `atLeast` (an update of `row` never checks that where nobody
 * said yes to more); with where its manifest says each comes from (`requiresFrom`). The one rule for the page's count, `details` and
 * `pi-roam plugin list`.
 */
export function needsOf(
	row: PluginRow,
	holderOf: (name: PluginName) => Holder | undefined,
	label: SourceLabel,
	requiresFrom: readonly RequirementSource[] = [],
): PluginNeed[] {
	const requires = row.manifest?.requires ?? [];
	return requires.flatMap((plugin): PluginNeed[] => {
		const from = requiresFrom.find((each) => each.plugin === plugin);
		const holder = holderOf(plugin);
		const state =
			holder === undefined
				? "missing"
				: switchedOff(holder.switch)
					? "off"
					: from?.atLeast !== undefined && !versionAtLeast(holder.version, from.atLeast)
						? "old"
						: undefined;
		if (state === undefined) return [];
		const source = from === undefined ? null : { request: from.source, label: label(from.source) };
		return [{ plugin, state, source, atLeast: from?.atLeast ?? null }];
	});
}

/** A judged row as the page lists it: its manifest's display fields, how many warnings and needs, its state and switch. */
function entryOf({ row, state, switch: current, needs }: JudgedRow): PluginEntry {
	const { manifest } = row;
	return {
		plugin: row.plugin,
		root: row.root,
		origin: row.origin,
		rootRequired: row.rootRequired,
		manifest: manifest === null ? null : manifestFields(manifest),
		warnings: row.warnings.length,
		needs: needs.length,
		state,
		switch: current,
	};
}

/** The plugins failing now on some host that runs. */
export function failingPlugins(failures: readonly HostFailures[]): ReadonlySet<PluginPath> {
	const failing = new Set<PluginPath>();
	for (const { failed } of failures) for (const { plugin } of failed) failing.add(plugin);
	return failing;
}

/**
 * Plugin `plugin`'s state over `lookups`, the first that applies: needs install (`install`; a restart takes it when
 * `restart` has it, else an Apply); failed (`failing`, from `failingPlugins`), `changedSince` when it is also dirty;
 * changed (`dirty`); loaded.
 */
function stateIn(plugin: PluginPath, { install, restart, dirty, failing }: Lookups): PluginState {
	if (install.has(plugin)) return restart.has(plugin) ? NEEDS_INSTALL_RESTART : NEEDS_INSTALL;
	const changed = dirty.has(plugin);
	if (failing.has(plugin)) return changed ? FAILED_CHANGED : FAILED;
	return changed ? CHANGED : LOADED;
}

// One object per state, so a row whose state stays keeps its value.
const NEEDS_INSTALL: PluginState = { kind: "needs_install", next: "apply" };
const NEEDS_INSTALL_RESTART: PluginState = { kind: "needs_install", next: "restart" };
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

/**
 * What the chip says over the marks, each running host's failures, the device policy, what an Apply would take now
 * (`toApply`) and how many plugin sources have an update (see the file's head): a problem in the device policy over
 * plugins before a restart; base files changed, an install only a restart loads, and a change of the policy need one.
 */
export function pluginsStatus(
	failures: readonly HostFailures[],
	marks: PluginMarks,
	policy: PluginsPolicy,
	toApply: number,
	updates: number,
): PluginsStatus {
	const failed = failingPlugins(failures).size;
	if (failed > 0) return { kind: "failed", count: failed };
	if (policy.change.kind === "invalid") return STATUS_POLICY;
	if (marks.base.length > 0 || marks.restart.length > 0 || policy.change.kind === "changed") return STATUS_RESTART;
	if (toApply > 0) return { kind: "changed", count: toApply };
	return updates > 0 ? { kind: "updates", count: updates } : STATUS_NONE;
}

/** How many changes an Apply would take now, over every row (never only the rows a page loaded; see `applyChangesOf`). */
export function toApplyOf(rows: readonly PluginRow[], marks: PluginMarks, owed: OwedState): number {
	return applyChangesOf(rows, marks, owed).length;
}

/**
 * The changes an Apply would take now, over every row: each plugin changed or needing an install an Apply takes (its
 * Chord name, by the marks: a failed build Chord keeps changed among them; an install only a restart loads is none), each plugin a committed change still owes (its row's Chord
 * name; by its name when no row shows it), and each owed repository (its rows' Chord names; the repository itself when
 * no row is under it: a source published and never installed). Each counted once, with every reason it has.
 */
export function applyChangesOf(rows: readonly PluginRow[], marks: PluginMarks, owed: OwedState): ApplyChange[] {
	const nameOf = new Map<string, PluginName>();
	const byName = new Map<string, PluginRow>();
	for (const row of rows)
		if (row.verdict.kind === "chosen" && row.manifest !== null) {
			byName.set(row.manifest.name, row);
			nameOf.set(row.plugin, row.manifest.name);
		}
	// Each change by its key (a Chord name, `name:` an owed name, `repository:` a repository), in the order first met.
	const changes = new Map<string, ApplyChange>();
	const add = (key: string, change: ApplyChange, why: ApplyWhy) => {
		const known = changes.get(key);
		if (known === undefined) changes.set(key, change);
		else if (known.kind !== "repository" && !known.why.includes(why)) known.why.push(why);
	};
	const folder = (plugin: PluginPath, why: ApplyWhy) =>
		add(plugin, { kind: "plugin", plugin, name: nameOf.get(plugin) ?? null, why: [why] }, why);
	for (const plugin of marks.dirty) folder(plugin, "files");
	const restart = new Set(marks.restart);
	for (const plugin of marks.install) if (!restart.has(plugin)) folder(plugin, "install");
	for (const [name, on] of Object.entries(owed.plugins)) {
		const row = byName.get(name);
		if (row !== undefined) folder(row.plugin, on);
		// An owed plugin's key is its declared name (`OwedState`), a plain string in its JSON.
		else add(`name:${name}`, { kind: "named", name: name as PluginName, why: [on] }, on);
	}
	if (owed.repositories.length === 0) return [...changes.values()];
	// Each row by its repository, its Chord name's first part (a repository's plugins are `<repository>/…`), once.
	const byRepository = new Map<string, PluginPath[]>();
	for (const { plugin } of rows) {
		const repository = plugin.split("/", 1)[0]!;
		const under = byRepository.get(repository);
		if (under === undefined) byRepository.set(repository, [plugin]);
		else under.push(plugin);
	}
	for (const { repository, source } of owed.repositories) {
		const under = byRepository.get(repository) ?? [];
		if (under.length === 0) add(`repository:${repository}`, { kind: "repository", repository, source }, "source");
		for (const plugin of under) folder(plugin, "source");
	}
	return [...changes.values()];
}

// One object per status without data.
const STATUS_POLICY: PluginsStatus = { kind: "policy" };
const STATUS_RESTART: PluginsStatus = { kind: "restart" };
const STATUS_NONE: PluginsStatus = { kind: "none" };
