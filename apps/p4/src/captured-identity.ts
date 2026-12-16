// The identity a change's targeted apply was made for (target §21, "On and off"): for each owed plugin, the folder
// holding its name and the other folders claiming it, captured from the installed discovery's rows after the change's
// write. It rides the targeted apply's context, so only that apply's discovery checks it, in the selection's hook,
// before anything is built: a name now held by another folder, claimed by other folders, or by none (its folder
// emptied, or reused for another plugin) rejects the discovery, so a switch never ships what it wasn't made for. A
// scope the rows refuse at the capture rolls nothing out (fail closed).

import { type Context, createContextKey, withContextValue } from "@earendil-works/chord/context";
import type { PluginName } from "@earendil-works/p4/v1";
import type { AppliedFolder } from "./applied-plugins.ts";
import type { NameScope, PluginRows } from "./plugin-rows.ts";

/** Per owed plugin name, the folder holding the name and the other folders claiming it, at the capture. */
export type CapturedIdentity = ReadonlyMap<
	PluginName,
	{ readonly winner: AppliedFolder; readonly claimants: readonly AppliedFolder[] }
>;

/** What a capture gave: the identity, or the first name whose scope the rows refuse, with why. */
export type Capture =
	| { readonly kind: "captured"; readonly identity: CapturedIdentity }
	| {
			readonly kind: "refused";
			readonly name: PluginName;
			readonly why: Extract<NameScope, { kind: "refused" }>["why"];
	  };

/** Captures each of `names` from `rows` (the installed discovery's, after the change's write). */
export function capture(names: readonly PluginName[], rows: PluginRows): Capture {
	const identity = new Map<PluginName, { winner: AppliedFolder; claimants: readonly AppliedFolder[] }>();
	for (const name of names) {
		const scope = rows.scopeOf(name);
		if (scope.kind === "refused") return { kind: "refused", name, why: scope.why };
		identity.set(name, { winner: scope.winner, claimants: scope.claimants });
	}
	return { kind: "captured", identity };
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
 * The first name of `identity` whose scope in `rows` (a fresh discovery's) differs from the capture: refused, another
 * folder holding it, or other folders claiming it (compared as folders, in any order); `undefined` when each holds.
 */
export function changedIdentity(identity: CapturedIdentity, rows: PluginRows): PluginName | undefined {
	for (const [name, captured] of identity) {
		const scope = rows.scopeOf(name);
		if (scope.kind === "refused" || !sameFolder(scope.winner, captured.winner)) return name;
		if (scope.claimants.length !== captured.claimants.length) return name;
		const claimed = new Set(scope.claimants.map(folderKey));
		if (!captured.claimants.every((folder) => claimed.has(folderKey(folder)))) return name;
	}
	return undefined;
}

/** Whether two folders are the same: their Chord name, root and real path. */
function sameFolder(a: AppliedFolder, b: AppliedFolder): boolean {
	return a.plugin === b.plugin && a.root === b.root && a.dir === b.dir;
}

/** A folder as one key, for a set of folders: its Chord name, root and real path. */
function folderKey(folder: AppliedFolder): string {
	return `${folder.plugin}\0${folder.root}\0${folder.dir}`;
}
