// Discovery's choice of which plugins load (Chord's `PluginsOptions.select`, target §21 "On and off"): every discovery
// is judged here, in one order, before Chord installs it; an excluded plugin is listed but never built or loaded, on
// any host. The order, each step a named place:
//
//   1. the manifest's rules (`PluginSelection.judge`, the selection's owner): each folder's verdict; a refused folder of
//      a root required as a whole but Pi's own (a test's tested root, an admin's folder of repositories) refuses the
//      discovery: no name says which of its plugins it was; a refused shipped folder is a row, the required set judges it;
//   2. the plugin sources' verdict and reserved names (`sources`): ERNDL-1737's place;
//   3. the required set (`required`, `required-plugins.ts`): for a targeted apply (`TARGETED_APPLY` in its context)
//      with what it takes and the installed discovery's required set;
//   4. the identity a targeted apply captured (`captured-identity.ts`: a switch's owed plugins, Check again's folder):
//      a target held or claimed otherwise now refuses the discovery;
//   5. the switches (`selectionOf`): which listed plugins are on.
//
// A place nobody filled does nothing, as its doc says. Every refused folder and every copy shadowed by the Pi's own is
// excluded (`choicesOf`), so an off name never runs through a second copy either. The judgement is kept with the
// choices it answered (Chord pairs them with the discovery it installs, `discovery.choices`), so the rows the base
// publishes are the ones Chord ran.

import { type Context, createContextKey } from "@earendil-works/chord/context";
import type { Discovery, PluginChoice } from "@earendil-works/chord/plugins";
import {
	appendedPath,
	type PluginName,
	type PluginOnOff,
	type PluginRow,
	type PluginSwitch,
	type PluginVerdict,
	type RequiredWhy,
} from "@earendil-works/p4/v1";
import type { AppliedIdentity } from "./applied-plugins.ts";
import { CaptureMoved, capturedIn, changedIdentity, targetWords } from "./captured-identity.ts";
import { unread } from "./observed-plugins.ts";
import { pluginRows } from "./plugin-rows.ts";
import { type PluginSelection, type SelectionSnapshot, shadowedByChord } from "./plugin-selection.ts";
import {
	type FileSwitches,
	type ListedPlugin,
	requiredOfRows,
	type SwitchInputs,
	selected,
	selectionOf,
} from "./plugin-switches.ts";
import { RequiredRefused, type RequiredScope } from "./required-plugins.ts";

/**
 * A targeted apply's scope (`Applying.applyOnly`), in the context its discovery runs in: which Chord names it takes.
 * The required set's check reads it.
 */
export const TARGETED_APPLY = createContextKey<(name: string) => boolean>("p4.targeted-apply");

/** No kind runs anything: a fresh discovery's scopes judged by its claims alone. */
const NOTHING_RUN: AppliedIdentity = { kinds: {} };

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
	 * The required set of `snapshot`'s listed plugins, each with why, judged in `scope` (a targeted apply's, or all); it
	 * rejects for what must stop the discovery (a required plugin missing, denied or refused, a targeted apply changing
	 * requiredness outside what it takes). Left out, a plugin of a required root (the shipped plugins, a test's tested
	 * root) is required by the base, and nothing else.
	 */
	readonly required?: (
		snapshot: SelectionSnapshot,
		scope: RequiredScope,
		context: Context,
	) => Promise<ReadonlyMap<PluginName, RequiredWhy>>;
};

/** Chord's `select` over the selection, the steps and the switches' inputs. */
export class SelectionHook {
	readonly #selection: Pick<PluginSelection, "judge" | "adopt">;
	readonly #steps: SelectionSteps;
	/**
	 * The switches' inputs: the device policy's deny as the start read it, the Pi's `pi.json` as the start read it and
	 * as each generation's turn since took it (`filed`), the app's switches as the start read them and as each switch
	 * since wrote them (`switched`).
	 */
	#inputs: SelectionInputs;
	/** Each judgement, by the choices it answered: what the installed discovery's `choices` finds again. */
	readonly #judged = new WeakMap<ReadonlyMap<string, PluginChoice>, SelectionSnapshot>();
	/** The required plugins of the installed discovery (the last adopted), by name, each with its Chord name. */
	#installed: ReadonlyMap<PluginName, string> = new Map();
	/**
	 * The required plugins the running hosts were last delivered: the start's, then each rollout's (`delivered`). What a
	 * targeted apply's set is compared with: a discovery installed without a rollout (a kind's first set, made at a
	 * page's first request or a worker's first start) changes `#installed`, never what the hosts already run.
	 */
	#delivered: ReadonlyMap<PluginName, string> | undefined;

	constructor(
		selection: Pick<PluginSelection, "judge" | "adopt">,
		inputs: SelectionInputs,
		steps: SelectionSteps = {},
	) {
		this.#selection = selection;
		this.#inputs = inputs;
		this.#steps = steps;
	}

	/** The switches' inputs now. */
	get inputs(): SelectionInputs {
		return this.#inputs;
	}

	/** Takes `file` as the Pi's `pi.json` on and off lists now: the next discovery chooses by them. */
	filed(file: FileSwitches): void {
		this.#inputs = { ...this.#inputs, file };
	}

	/** Takes `switches`, written to the selection store, as the app's: the next discovery chooses by them. */
	switched(switches: readonly PluginOnOff[]): void {
		const stored = new Map(this.#inputs.switches);
		for (const { plugin, on } of switches) stored.set(plugin, on);
		this.#inputs = { ...this.#inputs, switches: stored };
	}

	/** Which plugins of `found` load (Chord's hook): the file's head, in order. */
	readonly select = async (found: Discovery, context: Context): Promise<ReadonlyMap<string, PluginChoice>> => {
		// A discovery that can't be judged is refused: Chord installs nothing, and no host runs what nobody judged.
		const judged = await this.#selection.judge(found, context).catch((error: unknown) => {
			throw unread(error);
		});
		// A root required as a whole runs every folder of it or none: a refused folder may hold no name the required set
		// could name. Pi's own plugins are named: the required set (`required-plugins.ts`) judges a refused one by its name.
		const at = judged.rows.findIndex(
			(row) => row.rootRequired && row.origin !== "earendil" && row.verdict.kind === "refused",
		);
		const refused = judged.rows[at];
		// A refusal the start reports by name (`StartFailure` plugins): the name it claims, else its folder.
		if (refused?.verdict.kind === "refused") {
			const name = judged.verdicts[at]?.claim ?? refused.manifest?.name ?? refused.plugin;
			throw new RequiredRefused([
				`${name} in the required plugins folder ${refused.root} is refused: ${refused.verdict.reason}`,
			]);
		}
		const sourced = (await this.#steps.sources?.(judged, context)) ?? judged;
		const taken = context.value(TARGETED_APPLY);
		const scope: RequiredScope =
			taken === undefined ? ALL : { kind: "only", taken, delivered: this.#delivered ?? this.#installed };
		const required = (await this.#steps.required?.(sourced, scope, context)) ?? requiredOfRows(sourced.rows);
		// The identity a targeted apply was made for (a switch's, Check again's): any target of it now held or claimed
		// otherwise refuses the discovery before anything is built (`captured-identity.ts`).
		const captured = capturedIn(context);
		const changed = captured === undefined ? undefined : changedIdentity(captured, pluginRows(sourced, NOTHING_RUN));
		if (changed !== undefined)
			throw new CaptureMoved(
				`p4: ${targetWords(changed)} is not in the folder the change was made for any more: Apply delivers what the folders hold now`,
			);
		const switches = selectionOf(claimedPlugins(sourced), { ...this.#inputs, required });
		const snapshot = { ...sourced, rows: sourced.rows.map((row) => withSwitch(row, switches)) };
		const choices = choicesOf(snapshot.rows);
		this.#judged.set(choices, snapshot);
		return choices;
	};

	/** The judgement that answered `choices` (`ObservedPlugins` takes the installed discovery's), if this hook made it. */
	of(choices: ReadonlyMap<string, PluginChoice>): SelectionSnapshot | undefined {
		return this.#judged.get(choices);
	}

	/** Takes `snapshot`'s claims as the folders' last (`PluginSelection.adopt`): its discovery is the installed one. */
	adopt(snapshot: SelectionSnapshot): void {
		this.#selection.adopt(snapshot);
		this.#installed = requiredHolders(snapshot.rows);
		// The start's first set loads with its discovery's required plugins.
		this.#delivered ??= this.#installed;
	}

	/** Takes the installed discovery's required plugins as delivered: a rollout of it began (`ObservedPlugins`). */
	delivered(): void {
		this.#delivered = this.#installed;
	}
}

/**
 * The plugins the switches decide among, by name: each chosen row's, and each name only refused or shadowed rows claim
 * (by their manifests: a refused duplicate's) so that turning it off reaches them too. A folder whose manifest can't be
 * read claims no name here, nor does a copy Chord shadowed.
 */
function claimedPlugins(snapshot: SelectionSnapshot): ListedPlugin[] {
	const listed = new Map<PluginName, ListedPlugin>();
	for (const row of snapshot.rows) {
		const { verdict, manifest } = row;
		// A copy Chord shadowed is no candidate: it claims nothing.
		if (manifest === null || shadowedByChord(row) || (listed.has(manifest.name) && verdict.kind !== "chosen"))
			continue;
		listed.set(manifest.name, { name: manifest.name, manifest });
	}
	return [...listed.values()];
}

/** The chosen rows of `rows` whose switch says required, by name, each with its Chord name. */
function requiredHolders(rows: readonly PluginRow[]): ReadonlyMap<PluginName, string> {
	const holders = new Map<PluginName, string>();
	for (const row of rows)
		if (row.verdict.kind === "chosen" && row.manifest !== null && row.switch?.kind === "required")
			holders.set(row.manifest.name, row.plugin);
	return holders;
}

/** Every plugin in the required set's scope: one value. */
const ALL: RequiredScope = { kind: "all" };

/** `row` with its switch from `switches` (a chosen row's), else as it is (a refused or shadowed row has none). */
function withSwitch(row: PluginRow, switches: ReadonlyMap<PluginName, PluginSwitch>): PluginRow {
	const current = row.manifest === null ? undefined : switches.get(row.manifest.name);
	return row.verdict.kind !== "chosen" || current === undefined ? row : { ...row, switch: current };
}

/**
 * Chord's choice for each row, by its Chord name: a chosen row's plugin loads when its switch selects it (required when
 * its switch is), else it is excluded with why (an off name's other claimants are refused or shadowed: excluded too, so
 * an off name never runs through a second copy); every refused row is excluded with its refusal, every row shadowed by
 * the Pi's own copy of its name with what shadows it. A copy Chord shadowed gets none (never handed to the hook). A
 * chosen row's choice is never replaced by another row's of the same Chord name.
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
	for (const { plugin, verdict } of rows) {
		if (verdict.kind === "chosen" || choices.has(plugin)) continue;
		if (verdict.kind === "refused") choices.set(plugin, { kind: "exclude", reason: verdict.reason });
		// A copy Chord shadowed was never handed to the hook: no choice names it.
		else if (shadowedByChord({ plugin, verdict })) continue;
		else choices.set(plugin, { kind: "exclude", reason: shadowedWhy(verdict) });
	}
	return choices;
}

/** Why a folder shadowed by the Pi's own copy of its name is excluded, in words. */
function shadowedWhy(verdict: Extract<PluginVerdict, { kind: "shadowed" }>): string {
	const { by } = verdict;
	return `shadowed by ${by.kind === "row" ? (appendedPath(by.root, by.plugin) ?? by.plugin) : by.path}`;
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
