// An install: the source asked for, and with it the sources its plugins say their required plugins come from
// (`requiresFrom` in `plugin.json`; target §21, "Plugin sources"). `stageInstall` walks the requirements of what it
// stages, one at a time, against the plugins as the install would leave them: those of the staged sources, and those
// here whose source it doesn't update. A required plugin that isn't among them is staged from its source, one older
// than `atLeast` is staged as its own source's update, and what those plugins require follows in turn, until nothing is
// left (a plugin staged already ends a cycle). A name without a source is no step: it is shown as it stands. All of it
// is one list, shown before anything is installed and installed whole or not at all (`PluginSources.install`), so
// whatever can't be brought refuses the install, with who needs it. `changedSince` asks the same question again at the
// install's turn.

import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import {
	type Artifact,
	type PluginManifest,
	type PluginName,
	type PluginRow,
	type PluginSourceKey,
	type PluginSwitch,
	switchedOff,
} from "@earendil-works/pi-roam/v1";
import { configSourceText } from "../api/v1/shared/config-layer.ts";
import type { EffectiveSources } from "./effective.ts";
import { parseSource, type SourceSpec, sourceKey, sourceLabel } from "./source.ts";
import type { Staged, StageResult } from "./staging.ts";
import { artifactMeets, jointRequest, versionAtLeast } from "./versions.ts";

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
	/** What its plugins require and isn't here as they need it, in the order found. */
	readonly required: readonly RequiredSource[];
	/** Every staged source of it: `asked`, then those of `required`. */
	readonly sources: readonly Staged[];
	/** The plugins here and off that one of its plugins requires: what the install may turn on. */
	readonly offered: readonly PluginName[];
	/** The switches committed with it (`switchesOf`), as shown. */
	readonly switches: readonly InstallSwitch[];
	/** What the person should know of what comes with it: a plugin that stays off, comes on though off, or goes. */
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
	plugin(name: PluginName): PluginRow | undefined;
	/** The manifest of the plugin of `row` as that discovery finds it; undefined when it wouldn't choose it there. */
	found(row: PluginRow): PluginManifest | undefined;
	/** The chosen plugins of the source linked as `link`. */
	under(link: string): readonly PluginName[];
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
type Bringing = Pick<StagedInstall, "asked" | "required">;

/** The sources of an install, the one asked for first. */
function sourcesOf({ asked, required }: Bringing): readonly Staged[] {
	return [asked, ...required.map(({ staged }) => staged)];
}

/**
 * `asked` with the sources its plugins need brought along (the file's head), each fetched and checked, nothing
 * installed. Owns every copy until it answers an install: a refusal, a failure, a caller that left (`context`) or the
 * deadline discards them all, each on its own.
 */
export async function stageInstall(asked: Staged, pi: InstallStaging, context: Context): Promise<StagedInstallResult> {
	const required: RequiredSource[] = [];
	const deadline = AbortSignal.timeout(pi.within);
	let install: StagedInstall | undefined;
	try {
		const now = await bringRequired(asked, required, pi, withAbortSignal(deadline, context));
		if (now.kind !== "met") return now;
		const whole = { asked, required };
		const why = await now.refusal(sourcesOf(whole));
		if (why !== undefined) return refused(why);
		install = {
			kind: "install",
			...whole,
			sources: sourcesOf(whole),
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
 * The switches `install` commits, decided for each plugin of its sources by how it stands before and after: one that is
 * here stays on or off as it is, whatever its new manifest's default (turning one on is the person's, `offered`); one
 * that is new comes on when a plugin of the install names it in `requiresFrom`, whatever its default or a switch from an
 * earlier time here; any other new one, also one required by name alone, is as those say, as before the field. Only a
 * switch that would say otherwise is written; a lock never is.
 */
function switchesOf(install: Bringing, now: InstalledNow): InstallSwitch[] {
	const sourced = sourcedNames(install);
	return stagedPlugins(install).flatMap(({ name, default: byDefault }) => {
		const after = now.switchOf(name, byDefault);
		if (after.kind !== "free") return [];
		const before = now.plugin(name)?.manifest;
		const on = before ? !switchedOff(now.switchOf(name, before.default)) : after.on || sourced.has(name);
		return on === after.on ? [] : [{ plugin: name, on, stored: after.from === "app" ? after.on : null }];
	});
}

/** Whether two lists hold the same texts in the same order. */
function sameTexts(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((text, at) => text === b[at]);
}

/** Stages into `required` what is needed, step by step, until nothing is: the Pi as last looked at; else why not. */
async function bringRequired(
	asked: Staged,
	required: RequiredSource[],
	pi: InstallStaging,
	context: Context,
): Promise<({ readonly kind: "met" } & InstalledNow) | Exclude<StageResult, Staged>> {
	for (;;) {
		context.abortSignal?.throwIfAborted();
		const now = await pi.now(context);
		const step = nextStep({ asked, required }, now);
		if (step.kind === "done") return { kind: "met", ...now };
		if (step.kind === "refused") return step;
		if (required.length === REQUIRED_MAX)
			return { kind: "refused", why: `${asked.label} requires more than ${REQUIRED_MAX} other plugin sources` };
		const result = await pi.stage(step.request, context);
		if (result.kind !== "staged") return { kind: result.kind, why: `${step.needed}: ${result.why}` };
		required.push(
			step.kind === "add" ? { kind: "add", staged: result } : { kind: "update", staged: result, from: step.from },
		);
		// Asked of the source itself: a plugin of that name found elsewhere meanwhile is no reason to install this one.
		if (step.kind === "add" && !result.plugins.some(({ manifest }) => manifest.name === step.plugin))
			return refused(`${result.label} doesn't hold ${step.needed}`);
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

/** The plugins the install's plugins require that are here and off now, and still here after it, in their order. */
function offeredNow(install: Bringing, now: InstalledNow): PluginName[] {
	const after = afterInstall(install, now);
	return [...requiredNames(install)].filter(
		(name) => isOff(now.plugin(name), now) && (after.given.has(name) || after.here(name) !== undefined),
	);
}

/** Whether the plugin here of `row` is off, by its manifest as found now: what the install's rollout goes by. */
function isOff(row: PluginRow | undefined, now: InstalledNow): boolean {
	const manifest = row === undefined ? null : (now.found(row) ?? row.manifest);
	return manifest !== null && switchedOff(now.switchOf(manifest.name, manifest.default));
}

/**
 * What the person should know of what comes with the install: a new plugin a lock keeps off, a required one that its
 * default or an earlier switch has off and whether it comes on (`switchesOf`), and the plugins an update takes away.
 */
function notesOf(install: Bringing, now: InstalledNow): string[] {
	const { given } = afterInstall(install, now);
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
		...install.required.flatMap((each) => {
			const gone = each.kind === "update" ? now.under(each.staged.link).filter((name) => !given.has(name)) : [];
			return gone.length === 0
				? []
				: [`${each.staged.label} no longer holds ${gone.join(", ")}: removed with its update`];
		}),
	];
}

/** The plugins as an install leaves them. */
type AfterInstall = {
	/** The staged plugins by name. */
	readonly given: ReadonlyMap<PluginName, { readonly by: Staged; readonly version: string }>;
	/** The plugin here that stays as it is: none whose source the install updates (`given` says what that one holds then). */
	here(name: PluginName): PluginRow | undefined;
};

/** The plugins as `install` leaves those here `now`. */
function afterInstall(install: Bringing, now: InstalledNow): AfterInstall {
	const replaced = new Set(sourcesOf(install).map(({ link }) => link));
	return {
		given: new Map(
			sourcesOf(install).flatMap((by) =>
				by.plugins.map(({ manifest }) => [manifest.name, { by, version: manifest.version }] as const),
			),
		),
		here: (name) => {
			const row = now.plugin(name);
			return row === undefined || replaced.has(linkOf(row)) ? undefined : row;
		},
	};
}

/** The source link a plugin's Chord name starts with, if it is a source's. */
function linkOf(row: PluginRow): string {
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
 * so two plugins naming different sources (or versions of one) for what is missing are refused before either is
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
	const steps: (Exclude<Step, { readonly kind: "done" | "refused" }> | Missing | Listed)[] = [];
	for (const { manifest } of judging.sources.flatMap(({ plugins }) => plugins)) {
		for (const requirement of manifest.requiresFrom ?? []) {
			const step = stepFor(manifest.name, requirement, judging);
			if (step.kind === "refused") return step;
			if (step.kind !== "done") steps.push(step);
		}
	}
	// A listed source may give the plugin once an update of this install is staged: judged again then.
	const listed = steps.find((step) => step.kind === "listed");
	if (listed !== undefined && !steps.some(({ kind }) => kind === "update")) return refused(listed.why);
	const next = steps.find((step) => step.kind !== "listed") ?? DONE;
	if (next.kind !== "missing") return next;
	// Every missing plugin's source was noted by the pass.
	const { request } = judging.wanted.get(next.source) as Wanted;
	return { kind: "add", plugin: next.plugin, request, needed: next.needed };
}

/** A missing plugin and the source to stage for it: with which request is known once every requirement was judged. */
type Missing = {
	readonly kind: "missing";
	readonly plugin: PluginName;
	readonly source: PluginSourceKey;
	readonly needed: string;
};

/** A missing plugin whose source is listed already, but doesn't give it now: refused with `why` unless updated here. */
type Listed = { readonly kind: "listed"; readonly why: string };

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
	/** What is asked of each source of a missing plugin, the request that does for all so far: filled by the pass. */
	readonly wanted: Map<PluginSourceKey, Wanted>;
};

/** What `requirement` of plugin `by` takes: met by a staged plugin or one here, its source to stage, or a refusal. */
function stepFor(by: PluginName, requirement: Requirement, judging: Judging): Step | Missing | Listed {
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
			if (staged.by.request !== from.request && !artifactMeets(staged.by.artifact, from.spec))
				return refused(twoVersions(staged.by.label, from));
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
	if (judging.now.list.sources.some(({ source }) => source === from.source))
		return {
			kind: "listed",
			why: `${from.label} is a plugin source already, but ${needed}, isn't here: update or retry it first`,
		};
	const before = judging.wanted.get(from.source);
	const joint = before === undefined ? from.spec : jointRequest(before.spec, from.spec);
	if (before !== undefined && joint === undefined) return refused(twoVersions(`${before.label} (${before.by})`, from));
	if (before === undefined || joint === from.spec) judging.wanted.set(from.source, from);
	return { kind: "missing", plugin: name, source: from.source, needed };
}

/** What `requirement` of plugin `by` takes of the plugin `here`: kept while it will do, else its own source's update. */
function stepForHere(by: PluginName, { plugin: name, atLeast }: Requirement, here: PluginRow, now: InstalledNow): Step {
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
	if (view.layer === "admin") return kept(`from ${view.label}, which the device policy lists`);
	if (view.spec.kind === "dir") return kept(`from ${view.label}: update it there first`);
	if (view.pinned)
		return kept(`from ${view.label}, which is pinned: remove it, then install a newer version (its data stays)`);
	if (view.mayRun === undefined) return kept(`from ${view.label}, which isn't settled: retry it first`);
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

/** What two plugins asking for versions of one source that don't fit each other are refused with. */
function twoVersions(other: string, { label, by }: Wanted): string {
	return `one source is asked for as ${other} and as ${label} (${by}): install the one you want first`;
}

/** A refusal saying `why`. */
function refused(why: string) {
	return { kind: "refused", why } as const;
}
