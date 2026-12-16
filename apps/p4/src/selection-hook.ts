// Discovery's choice of which plugins load (Chord's `PluginsOptions.select`, target §21 "On and off"): every discovery
// is judged here, in one order, before Chord installs it; an excluded plugin is listed but never built or loaded, on
// any host. The order, each step a named place:
//
//   1. the manifest's rules (`PluginSelection.judge`, the selection's owner): each folder's verdict;
//   2. the plugin sources' verdict and reserved names (`sources`): ERNDL-1737's place;
//   3. the required set (`required`): ERNDL-1842's place;
//   4. the identity a targeted apply captured: the switch change's place, with the targeted apply;
//   5. the switches (`selectionOf`): which listed plugins are on.
//
// A place nobody filled does nothing, as its doc says. The judgement is kept with the choices it answered (Chord pairs
// them with the discovery it installs, `discovery.choices`), so the rows the base publishes are the ones Chord ran.

import type { Context } from "@earendil-works/chord/context";
import type { Discovery, PluginChoice, PluginsDiscovery } from "@earendil-works/chord/plugins";
import type { PluginName, PluginRow, PluginSwitch, RequiredWhy } from "@earendil-works/p4/v1";
import { unread } from "./observed-plugins.ts";
import type { PluginSelection, SelectionSnapshot } from "./plugin-selection.ts";
import { type ListedPlugin, type SwitchInputs, selected, selectionOf } from "./plugin-switches.ts";

/** What the switches read besides the required set: the device policy's deny, the Pi's file, the app's switches. */
export type SelectionInputs = Omit<SwitchInputs, "required">;

/** The places other steps fill (the file's head); each one left out does what its doc says. */
export type SelectionSteps = {
	/**
	 * The plugin sources' verdict and reserved names: `snapshot` with the folders it refuses refused. Left out (until
	 * ERNDL-1737 fills it), no folder is refused for its source.
	 */
	readonly sources?: (snapshot: SelectionSnapshot, context: Context) => Promise<SelectionSnapshot>;
	/**
	 * The required set of `snapshot`'s listed plugins, each with why; it rejects for what must stop the discovery (a
	 * required plugin missing, denied or refused). Left out (until ERNDL-1842 fills it), a plugin of a required root (the
	 * shipped plugins, a test's tested root) is required by the base, and nothing else.
	 */
	readonly required?: (snapshot: SelectionSnapshot, context: Context) => Promise<ReadonlyMap<PluginName, RequiredWhy>>;
};

/** Chord's `select` over the selection, the steps and the switches' inputs. */
export class SelectionHook {
	readonly #selection: Pick<PluginSelection, "judge">;
	readonly #steps: SelectionSteps;
	/** The switches' inputs now: read at each discovery. */
	#inputs: SelectionInputs;
	/** Each judgement, by the choices it answered: what the installed discovery's `choices` finds again. */
	readonly #judged = new WeakMap<ReadonlyMap<string, PluginChoice>, SelectionSnapshot>();

	constructor(selection: Pick<PluginSelection, "judge">, inputs: SelectionInputs, steps: SelectionSteps = {}) {
		this.#selection = selection;
		this.#inputs = inputs;
		this.#steps = steps;
	}

	/** Which plugins of `found` load (Chord's hook): the file's head, in order. */
	readonly select = async (found: Discovery, context: Context): Promise<ReadonlyMap<string, PluginChoice>> => {
		// A discovery that can't be judged is refused: Chord installs nothing, and no host runs what nobody judged.
		const judged = await this.#selection.judge(found, context).catch((error: unknown) => {
			throw unread(error);
		});
		const sourced = (await this.#steps.sources?.(judged, context)) ?? judged;
		const required = (await this.#steps.required?.(sourced, context)) ?? requiredByRoot(sourced);
		const switches = selectionOf(listedOf(sourced), { ...this.#inputs, required });
		const snapshot = { ...sourced, rows: sourced.rows.map((row) => withSwitch(row, switches)) };
		const choices = choicesOf(snapshot.rows);
		this.#judged.set(choices, snapshot);
		return choices;
	};

	/**
	 * The judgement of `discovery` as Chord installed it: the one `select` made for its choices, as that discovery's;
	 * one no hook chose for (the component's empty first discovery) judged now.
	 */
	judge(discovery: PluginsDiscovery, context: Context): Promise<SelectionSnapshot> {
		const judged = discovery.choices === undefined ? undefined : this.#judged.get(discovery.choices);
		return judged === undefined
			? this.#selection.judge(discovery, context)
			: Promise.resolve({ ...judged, discovery });
	}
}

/** The chosen rows' plugins, by their manifests: what the switches decide among. */
function listedOf(snapshot: SelectionSnapshot): ListedPlugin[] {
	return snapshot.rows.flatMap((row) =>
		row.verdict.kind === "chosen" && row.manifest !== null
			? [{ name: row.manifest.name, manifest: row.manifest }]
			: [],
	);
}

/** The required set while no step gives one: each chosen plugin of a required root, by the base. */
function requiredByRoot(snapshot: SelectionSnapshot): ReadonlyMap<PluginName, RequiredWhy> {
	const required = new Map<PluginName, RequiredWhy>();
	for (const row of snapshot.rows) {
		if (row.verdict.kind === "chosen" && row.manifest !== null && row.rootRequired)
			required.set(row.manifest.name, BASE);
	}
	return required;
}

/** Required by the base: one value. */
const BASE: RequiredWhy = { kind: "base" };

/** `row` with its switch from `switches` (a chosen row's), else as it is (a refused or shadowed row has none). */
function withSwitch(row: PluginRow, switches: ReadonlyMap<PluginName, PluginSwitch>): PluginRow {
	const current = row.manifest === null ? undefined : switches.get(row.manifest.name);
	return row.verdict.kind !== "chosen" || current === undefined ? row : { ...row, switch: current };
}

/**
 * Chord's choice for each chosen row, by its Chord name: a selected one loads (required when its switch is), any other
 * is excluded with why. A refused or shadowed row gets none: it loads as its root says.
 */
function choicesOf(rows: readonly PluginRow[]): ReadonlyMap<string, PluginChoice> {
	const choices = new Map<string, PluginChoice>();
	for (const row of rows) {
		if (row.verdict.kind !== "chosen" || row.switch === null) continue;
		choices.set(
			row.plugin,
			selected(row.switch)
				? { kind: "load", required: row.switch.kind === "required" }
				: { kind: "exclude", reason: offWhy(row.switch) },
		);
	}
	return choices;
}

/** Why a plugin is off, in words (Chord's `excluded` reason, a log's line). */
function offWhy(off: PluginSwitch): string {
	if (off.kind !== "locked") return "turned off";
	switch (off.by.kind) {
		case "denied":
			return "denied by the device policy";
		case "file":
			return "turned off in pi.json";
		case "base":
			return `off: ${off.by.reason}`;
	}
}
