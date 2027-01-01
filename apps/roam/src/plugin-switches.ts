// Which plugins load (target §21, "On and off"), after the manifest's rules and the required set: the strongest source
// that says something about a plugin decides. Required (with the requirements of what is required, promoted before
// this rule), the device policy's `deny`, the base's always-on list, the Pi's `pi.json` `plugins.off` / `plugins.on`,
// the app's switch, the manifest's `default`. `requires` never excludes anything: it only shapes what a switch asks to
// turn off or on with it (`proposalFor`).

import type { PluginManifestV2, PluginName, PluginRowV2 } from "@earendil-works/pi-roam/v1";
import type { ConfigSource } from "./api/v1/shared/config-layer.ts";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import {
	type Blocker,
	type PluginSwitch,
	type RequiredWhy,
	type SwitchLock,
	type SwitchRefusal,
	type SwitchRequest,
	switchedOff,
} from "./api/v1/shared/plugin-state.ts";
import type { ConfigState, LayerRead } from "./config/config-file.ts";
import { configOrigin } from "./config/config-origin.ts";
import type { PiConfig } from "./config/pi-config.ts";

/** What the rule reads besides the manifests: the required set, the denied, the Pi's file and the app's switches. */
export type SwitchInputs = {
	/** The required set for this discovery, each with why. */
	readonly required: ReadonlyMap<PluginName, RequiredWhy>;
	/** The device policy's `deny`, each with the source that denies it; fixed at the start. */
	readonly denied: ReadonlyMap<PluginName, ConfigSource>;
	/** The Pi's `pi.json` `plugins.off` and `plugins.on`. */
	readonly file: FileSwitches;
	/** The app's switches (the selection store's `switches`). */
	readonly switches: ReadonlyMap<PluginName, boolean>;
};

/** The Pi's `pi.json` on and off lists, each entry with its source. A name in both is in neither. */
export type FileSwitches = {
	readonly off: ReadonlyMap<PluginName, ConfigSource>;
	readonly on: ReadonlyMap<PluginName, ConfigSource>;
};

/**
 * The Pi's own `pi.json`'s on and off lists in `state` (its read value, or the last good one while it is unreadable),
 * each entry with the source that set it. An entry that is no plugin name is left out (the file's report says so).
 */
export function fileSwitchesOf<A>(state: ConfigState<PiConfig, A>): FileSwitches {
	const plugins = applied(state.layers.pi)?.plugins;
	return { off: entriesOf(state, "off", plugins?.off ?? []), on: entriesOf(state, "on", plugins?.on ?? []) };
}

/** A layer's value in force: read, or held while unreadable; none when absent. */
function applied<T>(layer: LayerRead<T>): T | undefined {
	return layer.kind === "read" ? layer.value : layer.kind === "unreadable" ? layer.held?.value : undefined;
}

/** The plugin names of one of the file's lists (`list`, `names`), each with its source. */
function entriesOf<A>(
	state: ConfigState<PiConfig, A>,
	list: "off" | "on",
	names: readonly string[],
): ReadonlyMap<PluginName, ConfigSource> {
	const entries = new Map<PluginName, ConfigSource>();
	names.forEach((name, at) => {
		const origin = configOrigin(state, `/plugins/${list}/${at}`, ["pi"]);
		// Checked: a plugin name (a trust boundary: a file people edit).
		if (pluginNameProblem(name) === undefined && origin !== undefined) entries.set(name as PluginName, origin.source);
	});
	return entries;
}

/** A plugin the rule judges: its declared name and its manifest. */
export type ListedPlugin = { readonly name: PluginName; readonly manifest: PluginManifestV2 };

/** The chosen rows' plugins, by their manifests: what the rule judges and a switch is checked against. */
export function chosenPlugins(rows: readonly PluginRowV2[]): ListedPlugin[] {
	return rows.flatMap((row) =>
		row.verdict.kind === "chosen" && row.manifest !== null
			? [{ name: row.manifest.name, manifest: row.manifest }]
			: [],
	);
}

/** The required set as judged rows have it: each chosen row whose switch is required, with why. */
export function requiredOfRows(rows: readonly PluginRowV2[]): ReadonlyMap<PluginName, RequiredWhy> {
	const required = new Map<PluginName, RequiredWhy>();
	for (const { verdict, manifest, switch: current } of rows)
		if (verdict.kind === "chosen" && manifest !== null && current?.kind === "required")
			required.set(manifest.name, current.why);
	return required;
}

/**
 * The base's plugins that have no switch but aren't required, each with why: `pi.backup` (switched off, nothing would
 * trim its stores' outboxes, which grow with every commit). Its failure doesn't stop the start, as a required one's
 * does.
 */
export const ALWAYS_ON: ReadonlyMap<PluginName, string> = new Map([["pi.backup" as PluginName, "backups need it"]]);

/** Each plugin's switch, by name: the strongest source that says something about it. */
export function selectionOf(
	plugins: readonly ListedPlugin[],
	inputs: SwitchInputs,
): ReadonlyMap<PluginName, PluginSwitch> {
	return new Map(plugins.map(({ name, manifest }) => [name, switchOf(name, manifest, inputs)] as const));
}

/** Whether a switch selects its plugin: required, or on; `null` (a row with nothing to switch) never. */
export function selected(current: PluginSwitch | null): boolean {
	return current !== null && !switchedOff(current);
}

/** One plugin's switch, listed or not here yet: the first source in the rule's order that names it. */
export function switchOf(
	name: PluginName,
	manifest: Pick<PluginManifestV2, "default">,
	inputs: SwitchInputs,
): PluginSwitch {
	const required = inputs.required.get(name);
	if (required !== undefined) return { kind: "required", why: required };
	const lock = lockOf(name, inputs);
	if (lock !== undefined) return { kind: "locked", ...lock };
	const app = inputs.switches.get(name);
	if (app !== undefined) return { kind: "free", on: app, from: "app" };
	return { kind: "free", on: manifest.default === "on", from: "default" };
}

/** What locks `name` on or off, if anything does: the device policy's deny, the base, the Pi's file. */
function lockOf(name: PluginName, inputs: SwitchInputs): { readonly on: boolean; readonly by: SwitchLock } | undefined {
	const denied = inputs.denied.get(name);
	if (denied !== undefined) return { on: false, by: { kind: "denied", origin: denied } };
	const always = ALWAYS_ON.get(name);
	if (always !== undefined) return { on: true, by: { kind: "base", reason: always } };
	const off = inputs.file.off.get(name);
	const on = inputs.file.on.get(name);
	// A name in both of the file's lists says nothing: the file's report says so.
	if (off !== undefined && on !== undefined) return undefined;
	if (off !== undefined) return { on: false, by: { kind: "file", origin: off } };
	if (on !== undefined) return { on: true, by: { kind: "file", origin: on } };
	return undefined;
}

/**
 * Why `request` can't be written as asked, or nothing: names that are no plugin's, a named plugin that is required or
 * locked the other way, and (unless `others: "leave"`) what it needs switched with it. Turning plugins off, every
 * selected plugin that needs one of them (through `requires`, transitively) must go off too; turning plugins on, every
 * requirement that is off must come on. A plugin that can't follow (required, locked, denied, missing) is a terminal
 * blocker with why; else the extra names are one `also` proposal, which a second request naming them passes. One walk
 * over the plugins and their `requires`, cycles and self-edges included.
 */
export function proposalFor(
	request: SwitchRequest,
	plugins: readonly ListedPlugin[],
	inputs: SwitchInputs,
): readonly SwitchRefusal[] {
	const switches = selectionOf(plugins, inputs);
	const byName = new Map(plugins.map((plugin) => [plugin.name, plugin] as const));
	const named = new Set<PluginName>();
	const refusals: SwitchRefusal[] = [];
	for (const name of new Set(request.plugins)) {
		const problem = pluginNameProblem(name) ?? (switches.has(name as PluginName) ? undefined : "no plugin has it");
		if (problem !== undefined) refusals.push({ kind: "unknown", name, why: problem });
		// Checked above: a listed plugin's name.
		else named.add(name as PluginName);
	}
	for (const plugin of named) {
		const refusal = namedRefusal(plugin, switches.get(plugin)!, request.on);
		if (refusal !== undefined) refusals.push(refusal);
	}
	if (refusals.length > 0 || request.others === "leave") return refusals;
	const walk = request.on ? requirementsOf(named, byName, switches) : dependentsOf(named, plugins, switches);
	if (walk.blocked.length > 0) return walk.blocked;
	if (walk.also.length === 0) return [];
	const also = [...walk.also].sort();
	return [{ kind: "also", off: request.on ? [] : also, on: request.on ? also : [] }];
}

/** Why the named `plugin` can't be switched `on` (or off), if it can't: required, or locked the other way. */
function namedRefusal(plugin: PluginName, current: PluginSwitch, on: boolean): SwitchRefusal | undefined {
	if (current.kind === "required") return on ? undefined : { kind: "required", plugin, why: current.why };
	if (current.kind === "locked" && current.on !== on) return { kind: "locked", plugin, by: current.by };
	return undefined;
}

/** What a walk found: the extra names to switch, or the blockers that make it impossible. */
type Walk = { readonly also: readonly PluginName[]; readonly blocked: readonly SwitchRefusal[] };

/**
 * Turning `named` off: every selected plugin needing one of them, transitively (also through one that is off). A free
 * one goes off with them; a required or locked-on one blocks, with the chain from the named plugin to it.
 */
function dependentsOf(
	named: ReadonlySet<PluginName>,
	plugins: readonly ListedPlugin[],
	switches: ReadonlyMap<PluginName, PluginSwitch>,
): Walk {
	const dependents = new Map<PluginName, PluginName[]>();
	for (const { name, manifest } of plugins) {
		for (const requirement of manifest.requires) {
			const list = dependents.get(requirement);
			if (list === undefined) dependents.set(requirement, [name]);
			else list.push(name);
		}
	}
	return walked(
		named,
		(plugin) => dependents.get(plugin) ?? [],
		(plugin) => {
			const current = switches.get(plugin)!;
			// Off already: it needs nothing switched, but what needs it is walked (it may run, needing it through this
			// one).
			if (!selected(current)) return { kind: "pass" };
			if (current.kind === "required") return { kind: "blocked", reason: { kind: "required", why: current.why } };
			if (current.kind === "locked") return { kind: "blocked", reason: { kind: "locked", by: current.by } };
			return { kind: "switch" };
		},
	);
}

/**
 * Turning `named` on: every requirement that is off, transitively (also through one that is on). A free one comes on
 * with them; a denied, locked-off or missing one blocks, with the chain from the named plugin to it.
 */
function requirementsOf(
	named: ReadonlySet<PluginName>,
	byName: ReadonlyMap<PluginName, ListedPlugin>,
	switches: ReadonlyMap<PluginName, PluginSwitch>,
): Walk {
	return walked(
		named,
		(plugin) => byName.get(plugin)?.manifest.requires ?? [],
		(plugin) => {
			const current = switches.get(plugin);
			if (current === undefined) return { kind: "blocked", reason: { kind: "missing" } };
			// On already: it needs nothing switched, but its own requirements are walked (turning `named` on needs them
			// too).
			if (selected(current)) return { kind: "pass" };
			if (current.kind === "locked") {
				return {
					kind: "blocked",
					reason:
						current.by.kind === "denied"
							? { kind: "denied", origin: current.by.origin }
							: { kind: "locked", by: current.by },
				};
			}
			return { kind: "switch" };
		},
	);
}

/**
 * What a walk does with a plugin it reaches: leave it and walk on from it (`pass`), switch it too and walk on, or stop
 * with why.
 */
type Step =
	| { readonly kind: "pass" }
	| { readonly kind: "switch" }
	| { readonly kind: "blocked"; readonly reason: Blocker };

/**
 * Walks from `named` along `next`, judging each plugin reached once (`judge`): a blocked one is a refusal naming the
 * named plugin it was reached from and the chain to it.
 */
function walked(
	named: ReadonlySet<PluginName>,
	next: (plugin: PluginName) => readonly PluginName[],
	judge: (plugin: PluginName) => Step,
): Walk {
	// Each plugin reached, with the one it was reached from (`undefined` for a named plugin).
	const from = new Map<PluginName, PluginName | undefined>([...named].map((plugin) => [plugin, undefined] as const));
	const queue = [...named];
	const also: PluginName[] = [];
	const blocked: SwitchRefusal[] = [];
	for (let at = 0; at < queue.length; at++) {
		const plugin = queue[at]!;
		for (const reached of next(plugin)) {
			if (from.has(reached)) continue;
			from.set(reached, plugin);
			const step = judge(reached);
			switch (step.kind) {
				case "switch":
					also.push(reached);
					queue.push(reached);
					break;
				case "pass":
					queue.push(reached);
					break;
				case "blocked": {
					const through = chainTo(reached, from);
					blocked.push({ kind: "blocked", plugin: through[0]!, through: through.slice(1), reason: step.reason });
				}
			}
		}
	}
	return { also, blocked };
}

/** The chain from the named plugin `plugin` was reached from down to `plugin`, the named plugin first. */
function chainTo(plugin: PluginName, from: ReadonlyMap<PluginName, PluginName | undefined>): PluginName[] {
	const chain: PluginName[] = [];
	for (let at: PluginName | undefined = plugin; at !== undefined; at = from.get(at)) chain.push(at);
	return chain.reverse();
}
