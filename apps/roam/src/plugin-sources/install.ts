// An install: the source asked for, and with it the sources its plugins say their required plugins come from
// (`requiresFrom` in `plugin.json`; target §21, "Plugin sources"). `stageInstall` walks the requirements of what it
// stages, one at a time, against the plugins as the install would leave them: those of the staged sources, and those
// here whose source it doesn't update. A required plugin that isn't among them is staged from its source, one older
// than `atLeast` is staged as its own source's update, and what those plugins require follows in turn, until nothing is
// left (a plugin staged already ends a cycle). A name without a source is no step: it is shown as it stands. One
// version of a plugin runs in a Pi, so the newest is taken, and `atLeast` is the only bound: the highest of those who
// ask, in whatever order they are found. All of it is one list, shown before anything is installed and installed whole
// or not at all (`PluginSources.install`), so whatever can't be brought refuses the install, with who needs it. An
// update of a source walks the same way (`from`: what it runs now): one that brings nothing and takes no plugin away
// (`gone`) asks nobody. `changedSince` asks the same question again at the install's turn.

import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import {
	type Artifact,
	type PluginManifestV2,
	type PluginName,
	type PluginRowV2,
	type PluginSourceKey,
	type PluginSwitch,
	switchedOff,
} from "@earendil-works/pi-roam/v1";
import { configSourceText } from "../api/v1/shared/config-layer.ts";
import type { EffectiveSources, SourceView } from "./effective.ts";
import { parseSource, type SourceSpec, sameFollowed, sourceKey, sourceLabel } from "./source.ts";
import type { Staged, StageResult } from "./staging.ts";
import { versionAtLeast } from "./versions.ts";

/** A source an install brings with the one asked for: one that isn't here yet, or a newer copy of one that is. */
export type RequiredSource =
	| { readonly kind: "add"; readonly staged: Staged }
	/** `from`: what it runs now. */
	| { readonly kind: "update"; readonly staged: Staged; readonly from: Artifact };

/** An install fetched and checked, waiting for its submission: installed whole, or not at all. */
export type StagedInstall = {
	readonly kind: "install";
	/** The source asked for. */
	readonly asked: Staged;
	/** What it runs now, for the update of a listed source (`null`: nothing, its copy is gone); undefined for a new one. */
	readonly from: Artifact | null | undefined;
	/** The plugins here that its updates take away: in no source of it afterwards. */
	readonly gone: readonly PluginName[];
	/** What its plugins require and isn't here as they need it, in the order found. */
	readonly required: readonly RequiredSource[];
	/** Every staged source of it: `asked`, then those of `required`. */
	readonly sources: readonly Staged[];
	/** The plugins here and off that one of its plugins requires: what the install may turn on. */
	readonly offered: readonly PluginName[];
	/** The switches committed with it (`switchesOf`), as shown. */
	readonly switches: readonly InstallSwitch[];
	/**
	 * What the person should know of what comes with it: a plugin that stays off, comes on though off, or goes, one here
	 * that needs a newer version than it installs.
	 */
	readonly notes: readonly string[];
};

/** A switch an install commits with its sources; `stored`: what the app's own switch said before (`null`: nothing). */
export type InstallSwitch = { readonly plugin: PluginName; readonly on: boolean; readonly stored: boolean | null };

/** An install's staging: staged whole, refused or failed with why (nothing of it kept). */
export type StagedInstallResult = StagedInstall | Exclude<StageResult, Staged>;

/**
 * The plugins and sources of the running Pi as an install is judged by them: as the last Apply left them, held against a
 * discovery made for this look, which is what the install's own rollout will find.
 */
export type InstalledNow = {
	/** The chosen plugin holding `name`, on or off. */
	plugin(name: PluginName): PluginRowV2 | undefined;
	/** The manifest of the plugin of `row` as that discovery finds it; undefined when it wouldn't choose it there. */
	found(row: PluginRowV2): PluginManifestV2 | undefined;
	/** Every chosen plugin, on or off. */
	readonly chosen: readonly PluginRowV2[];
	/** The switch a plugin of `name` has, or would have once it is here, `byDefault` its manifest's default. */
	switchOf(name: PluginName, byDefault: "on" | "off"): PluginSwitch;
	/** Why the candidate check refuses `sources` published together, if it refuses one. */
	refusal(sources: readonly Staged[]): Promise<string | undefined>;
	readonly list: EffectiveSources;
	/** The server user's home, for labels. */
	readonly home: string;
};

/** What staging an install takes of the base. */
export type InstallStaging = {
	/** The running Pi, read anew at each step: it may change while a source is fetched. */
	now(context: Context): Promise<InstalledNow>;
	stage(request: string, context: Context): Promise<StageResult>;
	discard(staged: Staged): Promise<void>;
	/** How long bringing along all it requires may take, in milliseconds: each fetch has its own, shorter bound. */
	readonly within: number;
};

/** The most sources one install brings along: each names the next, so without a bound a hostile one never ends. */
const REQUIRED_MAX = 32;

/** What an install holds while it is staged. */
type Bringing = Pick<StagedInstall, "asked" | "from" | "required">;

/** The sources of an install, the one asked for first. */
function sourcesOf({ asked, required }: Pick<Bringing, "asked" | "required">): readonly Staged[] {
	return [asked, ...required.map(({ staged }) => staged)];
}

/**
 * `asked` (`from`: what it runs now, for an update) with the sources its plugins need brought along (the file's head),
 * each fetched and checked, nothing installed. Owns every copy until it answers an install: a refusal, a failure, a
 * caller that left (`context`) or the deadline discards them all, each on its own.
 */
export async function stageInstall(
	asked: Staged,
	from: StagedInstall["from"],
	pi: InstallStaging,
	context: Context,
): Promise<StagedInstallResult> {
	const required: RequiredSource[] = [];
	const deadline = AbortSignal.timeout(pi.within);
	let install: StagedInstall | undefined;
	try {
		const whole = { asked, from, required };
		const now = await bringRequired(whole, required, pi, withAbortSignal(deadline, context));
		if (now.kind !== "met") return now;
		const why = movedFrom(whole, now) ?? (await now.refusal(sourcesOf(whole)));
		if (why !== undefined) return refused(why);
		install = {
			kind: "install",
			...whole,
			sources: sourcesOf(whole),
			gone: goneWith(whole, now).flatMap(({ names }) => names),
			offered: offeredNow(whole, now),
			switches: switchesOf(whole, now),
			notes: notesOf(whole, now),
		};
		return install;
	} catch (error) {
		if (!deadline.aborted || context.abortSignal?.aborted === true) throw error;
		const minutes = Math.round(pi.within / 60_000);
		return { kind: "failed", why: `${asked.label}: fetching all it requires took longer than ${minutes} minutes` };
	} finally {
		if (install === undefined) await Promise.allSettled(sourcesOf({ asked, required }).map(pi.discard));
	}
}

/**
 * Why `install`, staged earlier, is no longer what was shown: a plugin it counted on is gone or older now, or one it
 * requires was switched. Undefined while it still is.
 */
export function changedSince(install: StagedInstall, now: InstalledNow): string | undefined {
	const step = nextStep(install, now);
	if (step.kind === "refused") return step.why;
	if (step.kind !== "done")
		return `${install.asked.label}: the plugins it requires changed since you looked: look it up again`;
	// All that was said of what is on and off after it.
	const [offered, notes, switches] = [offeredNow(install, now), notesOf(install, now), switchesOf(install, now)];
	const same =
		sameTexts(offered, install.offered) &&
		sameTexts(notes, install.notes) &&
		switches.length === install.switches.length &&
		switches.every(({ plugin, on, stored }, at) => {
			const shown = install.switches[at];
			return shown?.plugin === plugin && shown.on === on && shown.stored === stored;
		});
	if (same) return undefined;
	return `${install.asked.label}: the plugins it requires were switched since you looked: look it up again`;
}

/**
 * Whether plugin `name`, staged with `install` by `by`, its new manifest's default `byDefault`, is on after it: the one
 * decision its preview shows and its commit makes. One that is here stays on or off as it is, also when it moves to
 * another source or its new version has another default (turning one on is the person's, `offered`); but the updated
 * source's own plugins, staged with it again, follow their new defaults, as in any update. One that is new comes on when
 * a plugin of the install names it in `requiresFrom`, whatever its default or a switch from an earlier time here; any
 * other new one, also one required by name alone, is as those say, as before the field. A lock decides over all of it.
 */
function onAfter(
	name: PluginName,
	{ by, byDefault }: { readonly by: Staged; readonly byDefault: "on" | "off" },
	install: Bringing,
	now: InstalledNow,
): boolean {
	const after = now.switchOf(name, byDefault);
	if (after.kind !== "free") return !switchedOff(after);
	const row = now.plugin(name);
	if (row === undefined) return after.on || sourcedNames(install).has(name);
	const own = install.from !== undefined && by === install.asked && linkOf(row) === by.link;
	return own ? after.on : !isOff(row, now);
}

/** The switches `install` commits: only those that would say otherwise than decided (`onAfter`); a lock never is one. */
function switchesOf(install: Bringing, now: InstalledNow): InstallSwitch[] {
	return [...afterInstall(install, now).given].flatMap(([plugin, staged]) => {
		const after = now.switchOf(plugin, staged.byDefault);
		const on = onAfter(plugin, staged, install, now);
		if (after.kind !== "free" || on === after.on) return [];
		return [{ plugin, on, stored: after.from === "app" ? after.on : null }];
	});
}

/** Whether two lists hold the same texts in the same order. */
function sameTexts(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((text, at) => text === b[at]);
}

/** Stages into `required` what is needed, step by step, until nothing is: the Pi as last looked at; else why not. */
async function bringRequired(
	install: Bringing,
	required: RequiredSource[],
	pi: InstallStaging,
	context: Context,
): Promise<({ readonly kind: "met" } & InstalledNow) | Exclude<StageResult, Staged>> {
	for (;;) {
		context.abortSignal?.throwIfAborted();
		const now = await pi.now(context);
		const step = nextStep(install, now);
		if (step.kind === "done") return { kind: "met", ...now };
		if (step.kind === "refused") return step;
		if (required.length === REQUIRED_MAX)
			return {
				kind: "refused",
				why: `${install.asked.label} requires more than ${REQUIRED_MAX} other plugin sources`,
			};
		const result = await pi.stage(step.request, context);
		if (result.kind !== "staged") return { kind: result.kind, why: `${step.needed}: ${result.why}` };
		required.push(
			step.kind === "add" ? { kind: "add", staged: result } : { kind: "update", staged: result, from: step.from },
		);
		// Asked of the source itself: a plugin of that name found elsewhere meanwhile is no reason to install this one.
		if (step.kind === "add" && !result.plugins.some(({ manifest }) => manifest.name === step.plugin))
			return refused(`${result.label} doesn't hold ${step.needed}`);
		// A ref written alone turned out to be a tag: the manifest's rule (`fixedSource`), told only now.
		if (step.kind === "add" && result.pinned)
			return refused(`${step.needed}: ${result.label} is a tag, which never moves: requiresFrom takes a branch`);
	}
}

/** Every name the install's plugins require. */
function requiredNames(install: Bringing): ReadonlySet<PluginName> {
	return new Set(sourcesOf(install).flatMap(({ plugins }) => plugins.flatMap(({ requires }) => requires)));
}

/** The names the install's plugins give a source for. */
function sourcedNames(install: Bringing): ReadonlySet<PluginName> {
	return new Set(
		stagedPlugins(install).flatMap(({ requiresFrom }) => (requiresFrom ?? []).map(({ plugin }) => plugin)),
	);
}

/** The manifests of all it stages. */
function stagedPlugins(install: Bringing) {
	return sourcesOf(install).flatMap(({ plugins }) => plugins.map(({ manifest }) => manifest));
}

/** The plugins the install's plugins require that are here now, and here and off after it, in their order. */
function offeredNow(install: Bringing, now: InstalledNow): PluginName[] {
	const after = afterInstall(install, now);
	return [...requiredNames(install)].filter((name) => {
		const staged = after.given.get(name);
		if (staged === undefined) return isOff(after.here(name), now);
		return now.plugin(name) !== undefined && !onAfter(name, staged, install, now);
	});
}

/** Whether the plugin here of `row` is off, by its manifest as found now: what the install's rollout goes by. */
function isOff(row: PluginRowV2 | undefined, now: InstalledNow): boolean {
	const manifest = row === undefined ? null : (now.found(row) ?? row.manifest);
	return manifest !== null && switchedOff(now.switchOf(manifest.name, manifest.default));
}

/**
 * What the person should know of what comes with the install: a new plugin a lock keeps off, a required one that its
 * default or an earlier switch has off and whether it comes on (`onAfter`), the plugins an update takes away, and a
 * plugin here that needs a newer version of one it installs (that one's own row says so afterwards too).
 */
function notesOf(install: Bringing, now: InstalledNow): string[] {
	const { given, here } = afterInstall(install, now);
	const [required, sourced] = [requiredNames(install), sourcedNames(install)];
	return [
		...stagedPlugins(install).flatMap(({ name, default: byDefault }) => {
			if (now.plugin(name) !== undefined) return [];
			const lock = blocked(name, now);
			if (lock !== undefined) return [`${name} ${lock}: it stays off`];
			const current = now.switchOf(name, byDefault);
			if (current.kind !== "free" || current.on || !required.has(name)) return [];
			const why = current.from === "app" ? "was turned off here before" : "is off by default";
			return [`${name} ${why}: ${sourced.has(name) ? "turned on with this install" : "it stays off"}`];
		}),
		...goneWith(install, now).map(
			({ label, names }) => `${label} no longer holds ${names.join(", ")}: removed with its update`,
		),
		...now.chosen.flatMap((row) => {
			const name = row.manifest?.name;
			// Only one that stays as it is: what is staged was judged by the walk. One that is off needs nothing now.
			if (name === undefined || here(name) === undefined || isOff(row, now)) return [];
			return (row.manifest?.requiresFrom ?? []).flatMap(({ plugin, atLeast }) => {
				const by = given.get(plugin);
				return by === undefined || meets(by.version, atLeast)
					? []
					: [`${name}, which is here, needs ${plugin} ${atLeast} or newer: this installs ${by.version}`];
			});
		}),
	];
}

/**
 * Why the install can't take a plugin another source here holds, if it takes one: a plugin moves by the update of the
 * source that gives it up, which brings its new home along where it requires it.
 */
function movedFrom(install: Bringing, now: InstalledNow): string | undefined {
	const { given, here } = afterInstall(install, now);
	for (const [name, { by }] of given) {
		const row = here(name);
		const view = row === undefined ? undefined : now.list.byLink(linkOf(row));
		if (view !== undefined)
			return `${by.label} holds ${name}, which is here from ${view.label}: update or remove that one first`;
	}
	return undefined;
}

/** The plugins the install's updates take away, by source: here now, in no source of it afterwards. */
function goneWith(
	install: Bringing,
	now: InstalledNow,
): { readonly label: string; readonly names: readonly PluginName[] }[] {
	const { given } = afterInstall(install, now);
	const updated = [
		...(install.from === undefined ? [] : [install.asked]),
		...install.required.flatMap((each) => (each.kind === "update" ? [each.staged] : [])),
	];
	return updated.flatMap(({ link, label }) => {
		const names = now.chosen.flatMap((row) =>
			linkOf(row) === link && row.manifest !== null && !given.has(row.manifest.name) ? [row.manifest.name] : [],
		);
		return names.length === 0 ? [] : [{ label, names }];
	});
}

/** The plugins as an install leaves them. */
type AfterInstall = {
	/** The staged plugins by name. */
	readonly given: ReadonlyMap<
		PluginName,
		{ readonly by: Staged; readonly version: string; readonly byDefault: "on" | "off" }
	>;
	/** The plugin here that stays as it is: none whose source the install updates (`given` says what that one holds then). */
	here(name: PluginName): PluginRowV2 | undefined;
};

/** The plugins as `install` leaves those here `now`. */
function afterInstall(install: Bringing, now: InstalledNow): AfterInstall {
	const replaced = new Set(sourcesOf(install).map(({ link }) => link));
	return {
		given: new Map(
			sourcesOf(install).flatMap((by) =>
				by.plugins.map(
					({ manifest: { name, version, default: byDefault } }) => [name, { by, version, byDefault }] as const,
				),
			),
		),
		here: (name) => {
			const row = now.plugin(name);
			return row === undefined || replaced.has(linkOf(row)) ? undefined : row;
		},
	};
}

/** The source link a plugin's Chord name starts with, if it is a source's. */
function linkOf(row: PluginRowV2): string {
	return row.plugin.split("/")[0] ?? "";
}

/** Why a plugin of `name` can't be on whatever installs it: what locks it off; undefined when nothing does. */
function blocked(name: PluginName, now: InstalledNow): string | undefined {
	const current = now.switchOf(name, "on");
	if (current.kind !== "locked" || current.on || current.by.kind === "base") return undefined;
	return current.by.kind === "denied"
		? "is denied by the device policy"
		: `is turned off in ${configSourceText(current.by.origin)}`;
}

/** What an install lacks next: nothing, a source to stage (`needed`: the plugin and who requires it), or why it can't be. */
type Step =
	| { readonly kind: "done" }
	| { readonly kind: "add"; readonly plugin: PluginName; readonly request: string; readonly needed: string }
	| { readonly kind: "update"; readonly request: string; readonly needed: string; readonly from: Artifact }
	| { readonly kind: "refused"; readonly why: string };

const DONE = { kind: "done" } as const;

/**
 * The first requirement with a source that the plugins as the install leaves them don't meet, judged over all of them,
 * so two plugins naming different sources (or branches of one) for what is missing are refused before either is
 * fetched.
 */
function nextStep(install: Bringing, now: InstalledNow): Step {
	const judging: Judging = {
		now,
		sources: sourcesOf(install),
		after: afterInstall(install, now),
		added: new Set(install.required.flatMap((each) => (each.kind === "add" ? [each.staged] : []))),
		missing: new Map(),
		wanted: new Map(),
	};
	const steps: Step[] = [];
	for (const { manifest } of judging.sources.flatMap(({ plugins }) => plugins)) {
		for (const requirement of manifest.requiresFrom ?? []) {
			const step = stepFor(manifest.name, requirement, judging);
			if (step.kind === "refused") return step;
			if (step.kind !== "done") steps.push(step);
		}
	}
	return steps[0] ?? DONE;
}

/** What a plugin (`by`) asks of a source. */
type Wanted = RequestedSource & { readonly by: PluginName };

/** What one pass over an install's requirements judges them by. */
type Judging = {
	readonly now: InstalledNow;
	readonly sources: readonly Staged[];
	readonly after: AfterInstall;
	/** The staged sources brought along for a missing plugin. */
	readonly added: ReadonlySet<Staged>;
	/** The source of each missing plugin, as the first plugin naming one says it: filled by the pass. */
	readonly missing: Map<PluginName, Wanted>;
	/** What is asked of each source of a missing plugin, by the first asking: filled by the pass. */
	readonly wanted: Map<PluginSourceKey, Wanted>;
};

/** What `requirement` of plugin `by` takes: met by a staged plugin or one here, its source to stage, or a refusal. */
function stepFor(by: PluginName, requirement: Requirement, judging: Judging): Step {
	const { plugin: name, atLeast } = requirement;
	const needed = `${name}, which ${by} requires`;
	// Before anything can meet it: one that can't be on helps nobody, wherever it is.
	const lock = blocked(name, judging.now);
	if (lock !== undefined) return refused(`${needed}, ${lock}`);
	const from: Wanted = { ...requestedSource(requirement.source, judging.now.home), by };
	const staged = judging.after.given.get(name);
	if (staged !== undefined) {
		// Only of a source brought along for its name: the one asked for, and one here already, are the person's choice.
		if (judging.added.has(staged.by)) {
			if (staged.by.source !== from.source) return refused(twoSources(name, staged.by.label, from));
			if (!sameFollowed(requestedSource(staged.by.request, judging.now.home).spec, from.spec))
				return refused(twoBranches(staged.by.label, from));
		}
		if (meets(staged.version, atLeast)) return DONE;
		return refused(`${by} needs ${name} ${atLeast} or newer; ${staged.by.label} has ${staged.version}`);
	}
	const here = judging.after.here(name);
	if (here !== undefined) return stepForHere(by, requirement, here, judging.now);
	const first = judging.missing.get(name);
	if (first !== undefined && first.source !== from.source)
		return refused(twoSources(name, `${first.label} (${first.by})`, from));
	judging.missing.set(name, from);
	if (judging.sources.some(({ source }) => source === from.source))
		return refused(`${from.label} doesn't hold ${needed}`);
	// Its source is here without it: the source's newest may hold it (a plugin that moved there), judged once staged.
	const listed = judging.now.list.sources.find(({ source }) => source === from.source);
	if (listed !== undefined) return updateStep(listed, needed, `${needed}, isn't in ${listed.label} as it is here`);
	const before = judging.wanted.get(from.source);
	if (before === undefined) judging.wanted.set(from.source, from);
	else if (!sameFollowed(before.spec, from.spec)) return refused(twoBranches(`${before.label} (${before.by})`, from));
	return { kind: "add", plugin: name, request: from.request, needed };
}

/** What `requirement` of plugin `by` takes of the plugin `here`: kept while it will do, else its own source's update. */
function stepForHere(
	by: PluginName,
	{ plugin: name, atLeast }: Requirement,
	here: PluginRowV2,
	now: InstalledNow,
): Step {
	const needed = `${name}, which ${by} requires`;
	// A chosen plugin has a manifest: its row's name is the manifest's.
	const version = here.manifest?.version ?? "";
	// The rows are the last Apply's: what they say must still be found, and what is found be applied.
	const found = now.found(here);
	const fine = found !== undefined && meets(found.version, atLeast);
	if (fine && meets(version, atLeast)) return DONE;
	if (fine || meets(version, atLeast))
		return refused(`${needed}, changed on disk since the last Apply: apply it, then look again`);
	const kept = (where: string) => refused(`${by} needs ${name} ${atLeast} or newer; ${version} is here, ${where}`);
	if (here.origin === "earendil") return kept("as this Pi Roam ships it");
	const view = now.list.byLink(linkOf(here));
	if (view === undefined) return kept(`in ${here.dir}: update it there first`);
	return updateStep(view, needed, `${by} needs ${name} ${atLeast} or newer; ${version} is here from ${view.label}`);
}

/** The update of the listed source `view` for what is `needed`; refused, after `why`, where no install can update it. */
function updateStep(view: SourceView, needed: string, why: string): Step {
	if (view.layer === "admin") return refused(`${why}, which the device policy lists`);
	if (view.spec.kind === "dir") return refused(`${why}: update it there first`);
	if (view.pinned) return refused(`${why}, which is pinned: remove it, then install a newer version (its data stays)`);
	if (view.mayRun === undefined) return refused(`${why}, which isn't settled: retry it first`);
	return { kind: "update", request: view.request, needed, from: view.mayRun };
}

/** One entry of a manifest's `requiresFrom`. */
type Requirement = NonNullable<Staged["plugins"][number]["manifest"]["requiresFrom"]>[number];

/** A requirement's source: its request, read, with its key and label. */
type RequestedSource = {
	readonly source: PluginSourceKey;
	readonly spec: SourceSpec;
	readonly request: string;
	readonly label: string;
};

/** The source `request` names. */
function requestedSource(request: string, home: string): RequestedSource {
	const spec = parseSource(request, undefined);
	// The manifest's reader parsed it and wrote it with `requestOf`: it parses.
	if (spec.kind === "refused") throw new Error(`plugin sources: ${request} is no source`);
	return { source: sourceKey(spec), spec, request, label: sourceLabel(spec, home) };
}

/** Whether `version` will do where at least `atLeast` is asked for (any does where nothing is). */
function meets(version: string, atLeast: string | undefined): boolean {
	return atLeast === undefined || versionAtLeast(version, atLeast);
}

/** What two plugins naming different sources for `name` are refused with; one here already is kept, whatever its source. */
function twoSources(name: PluginName, other: string, { label, by }: Wanted): string {
	return `${name} would come from ${other} and from ${label} (${by}): install the one you want first`;
}

/** What two plugins naming a repository at two branches, or once with one, are refused with. */
function twoBranches(other: string, { label, by }: Wanted): string {
	return `one repository is asked for as ${other} and as ${label} (${by}): install the one you want first`;
}

/** A refusal saying `why`. */
function refused(why: string) {
	return { kind: "refused", why } as const;
}
