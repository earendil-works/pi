// The identity a targeted apply was made for (target §21, "On and off" and "Plugins"): for each of its targets (a
// plugin by its name: a switch's owed plugins, Check again on a folder claiming a name; or one folder by its row's
// key: Check again on a folder claiming none), the folder holding it and the other folders claiming its name, captured
// from the installed discovery's rows when the apply is asked for, with what each host kind ran then. It rides the targeted apply's context, so only that
// apply's discovery checks it, in the selection's hook, before anything is built: a target now held by another folder,
// claimed by other folders, or by none (its folder emptied, gone, or reused for another plugin) rejects the discovery
// (`CaptureMoved`), so a targeted apply never ships what it wasn't made for. A target the rows refuse at the capture
// rolls nothing out (fail closed).

import { type Context, createContextKey, withContextValue } from "@earendil-works/chord/context";
import type { PluginName, PluginPath, PluginRowKey } from "@earendil-works/pi-roam/v1";
import type { AppliedFolder, AppliedIdentity } from "./applied-plugins.ts";
import { type NameScope, type PluginRows, pluginRows, sameFolder } from "./plugin-rows.ts";
import type { SelectionSnapshot } from "./plugin-selection.ts";

/** What a targeted apply was made for: a plugin by its name, or one folder by its row's key. */
export type CaptureTarget =
	| { readonly kind: "name"; readonly name: PluginName }
	| { readonly kind: "folder"; readonly key: PluginRowKey };

/** One target, with the folder holding it and the other folders claiming its name, at the capture. */
export type CapturedTarget = {
	readonly target: CaptureTarget;
	readonly winner: AppliedFolder;
	readonly claimants: readonly AppliedFolder[];
};

/**
 * What a targeted apply was made for: each target as captured, and what each host kind ran then (`applied`): the
 * record a fresh discovery's scopes are judged against, so a folder that names a plugin only now still meets the
 * folder that runs it.
 */
export type CapturedIdentity = { readonly applied: AppliedIdentity; readonly targets: readonly CapturedTarget[] };

/** Why a target is refused: its scope's refusal, or `gone`: a folder no longer listed. */
export type CaptureRefusal = Extract<NameScope, { kind: "refused" }>["why"] | "gone";

/** What a capture gave: the identity, or the first target whose scope the rows refuse, with why and its folders. */
export type Capture =
	| { readonly kind: "captured"; readonly identity: CapturedIdentity }
	| {
			readonly kind: "refused";
			readonly target: CaptureTarget;
			readonly why: CaptureRefusal;
			readonly plugins: readonly PluginPath[];
	  };

/** Captures each of `targets` from `rows` (the installed discovery's, when the apply is asked for). */
export function capture(targets: readonly CaptureTarget[], rows: PluginRows): Capture {
	const captured: CapturedTarget[] = [];
	for (const target of targets) {
		const scope = scopeIn(target, rows);
		// Only a folder's scope is ever gone: a name's always answers.
		if (scope === undefined) return { kind: "refused", target, why: "gone", plugins: folderOf(target) };
		if (scope.kind === "refused") return { kind: "refused", target, why: scope.why, plugins: scope.plugins };
		captured.push({ target, winner: scope.winner, claimants: scope.claimants });
	}
	return { kind: "captured", identity: { applied: rows.applied(), targets: captured } };
}

/** `target`'s scope in `rows`: a name's, or a folder's alone (`undefined`: the folder is no longer listed). */
function scopeIn(target: CaptureTarget, rows: PluginRows): NameScope | undefined {
	return target.kind === "name" ? rows.scopeOf(target.name) : rows.folderScope(target.key.plugin, target.key.root);
}

/** A folder target's Chord name, as the folders of its refusal; none for a name. */
function folderOf(target: CaptureTarget): readonly PluginPath[] {
	return target.kind === "folder" ? [target.key.plugin] : [];
}

/** A target in words: its name, or its folder's Chord name. */
export function targetWords(target: CaptureTarget): string {
	return target.kind === "name" ? target.name : target.key.plugin;
}

const CAPTURED = createContextKey<CapturedIdentity>("pi.captured-identity");

/** `context` carrying `identity`: the targeted apply run in it checks it in its discovery. */
export function withCaptured(identity: CapturedIdentity, context: Context): Context {
	return withContextValue(CAPTURED, identity, context);
}

/** The identity the targeted apply running in `context` was made for; `undefined` for any other discovery. */
export function capturedIn(context: Context): CapturedIdentity | undefined {
	return context.value(CAPTURED);
}

/**
 * The first target of `identity` whose scope in `snapshot` (a fresh discovery's, judged against what ran at the
 * capture: every refusal rule applied again) differs from the capture: refused, gone, another folder holding it, or
 * other folders claiming it (compared as folders, in any order); `undefined` when each holds.
 */
export function changedIdentity(identity: CapturedIdentity, snapshot: SelectionSnapshot): CaptureTarget | undefined {
	const rows = pluginRows(snapshot, identity.applied);
	for (const captured of identity.targets) {
		const scope = scopeIn(captured.target, rows);
		if (scope === undefined || scope.kind === "refused" || !sameFolder(scope.winner, captured.winner))
			return captured.target;
		if (scope.claimants.length !== captured.claimants.length) return captured.target;
		const claimed = new Set(scope.claimants.map(folderKey));
		if (!captured.claimants.every((folder) => claimed.has(folderKey(folder)))) return captured.target;
	}
	return undefined;
}

/** A discovery refused because a target its targeted apply was made for moved: nothing is built; Apply delivers it. */
export class CaptureMoved extends Error {}

/** Whether `error` is the selection's refusal of a moved capture, as an apply's rejection carries it (or its cause). */
export function captureMoved(error: unknown): boolean {
	for (let at: unknown = error; at instanceof Error; at = at.cause) if (at instanceof CaptureMoved) return true;
	return false;
}

/** A folder as one key, for a set of folders: its Chord name, root and real path. */
function folderKey(folder: AppliedFolder): string {
	return `${folder.plugin}\0${folder.root}\0${folder.dir}`;
}
