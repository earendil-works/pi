// Check again on one plugin folder (target §21, "Plugins"): a targeted apply of the folder and the folders claiming
// its name, taken through the change queue (`PluginChanges.recheck`), so a fixed manifest loads without shipping any
// other pending edit.
//
// What it takes is the folder's scope on the rows judged now (`PluginRows.scopeOf` of the name it claims, else
// `folderScope`, the folder alone): a name that moved to another folder since it was applied, two folders claiming it,
// a copy the Pi's own shadows, or a folder no longer listed is refused with why, nothing built (a full Apply delivers
// those). The scope's capture goes with the apply's context to the selection's hook (`CAPTURED`): the discovery it
// judges must give the same folders, else it is refused before anything is built and Check again answers `moved`.

import { type Context, withContextValue } from "@earendil-works/chord/context";
import type { PluginName, PluginPath, PluginRowKey, RecheckAnswer } from "@earendil-works/p4/v1";
import type { AppliedFolder } from "./applied-plugins.ts";
import type { AppliedRollout } from "./applying.ts";
import type { Loaded } from "./plugin-changes.ts";
import { type NameScope, pluginRows } from "./plugin-rows.ts";
import { CAPTURED, type CaptureCheck, CaptureMoved } from "./selection-hook.ts";

/** Check again answered, with its rollout when one ran (what the queue pays debts by). */
export type Rechecked = { readonly answer: RecheckAnswer; readonly rollout: AppliedRollout | undefined };

/** Checks the folder `key` names again (the file's head), working in `own` from its turn on. */
export async function recheck(key: PluginRowKey, loaded: Loaded, own: Context): Promise<Rechecked> {
	const rows = loaded.rows();
	// The folder alone first: not listed, shadowed or moved is refused as it is. A folder claiming a name (its
	// manifest's, or its last readable one's) is checked by that name: every folder claiming it with it.
	const alone = rows.folderScope(key.plugin, key.root);
	if (alone === undefined) return refused("gone", [key.plugin]);
	if (alone.kind === "refused") return refused(alone.why, alone.plugins);
	const name = alone.winner.name ?? undefined;
	const target: Target = name === undefined ? { kind: "folder", key } : { kind: "name", name };
	const scope = target.kind === "folder" ? alone : rows.scopeOf(target.name);
	if (scope.kind === "refused") return refused(scope.why, scope.plugins);
	const taken = new Set<string>([scope.winner.plugin, ...scope.claimants.map(({ plugin }) => plugin)]);
	const applied = loaded.applied.value;
	const check: CaptureCheck = (snapshot) => movedWords(target, scope, scopeIn(target, pluginRows(snapshot, applied)));
	const plugins: PluginName[] = name === undefined ? [] : [name];
	try {
		const rollout = await loaded.applying.applyOnly(
			{ kind: "recheck", plugins },
			(chord) => taken.has(chord),
			withContextValue(CAPTURED, check, own),
		);
		return { answer: { kind: "applied", seq: rollout.record.seq }, rollout };
	} catch (error) {
		if (moved(error)) return refused("moved", [...taken] as PluginPath[]);
		throw error;
	}
}

/** What Check again targets: a plugin by the name it holds, or one folder by its row's key. */
type Target =
	| { readonly kind: "name"; readonly name: PluginName }
	| { readonly kind: "folder"; readonly key: PluginRowKey };

/** `target`'s scope in `rows`; `undefined` for a folder no longer listed. */
function scopeIn(target: Target, rows: ReturnType<typeof pluginRows>): NameScope | undefined {
	return target.kind === "name" ? rows.scopeOf(target.name) : rows.folderScope(target.key.plugin, target.key.root);
}

/**
 * Why `fresh` (the scope a discovery judges) isn't `captured` any more, or `undefined` when it gives the same winner
 * and the same claimants, as folders in any order.
 */
function movedWords(
	target: Target,
	captured: Extract<NameScope, { kind: "scope" }>,
	fresh: NameScope | undefined,
): string | undefined {
	const what = target.kind === "name" ? target.name : target.key.plugin;
	if (fresh === undefined) return `${what} is no longer listed: Apply delivers it`;
	if (fresh.kind === "refused") return `${what} moved while it was checked again (${fresh.why}): Apply delivers both`;
	const same =
		sameFolder(fresh.winner, captured.winner) &&
		fresh.claimants.length === captured.claimants.length &&
		fresh.claimants.every((claimant) => captured.claimants.some((each) => sameFolder(each, claimant)));
	return same ? undefined : `${what} moved to another folder while it was checked again: Apply delivers both`;
}

/** Whether `a` and `b` are one folder: the same Chord name, root and real path. */
function sameFolder(a: AppliedFolder, b: AppliedFolder): boolean {
	return a.plugin === b.plugin && a.root === b.root && a.dir === b.dir;
}

/** Whether `error` is the selection's refusal of a moved capture, as the apply's rejection carries it. */
function moved(error: unknown): boolean {
	for (let at: unknown = error; at instanceof Error; at = at.cause) if (at instanceof CaptureMoved) return true;
	return false;
}

/** A refused Check again, nothing built. */
function refused(why: Extract<RecheckAnswer, { kind: "refused" }>["why"], plugins: readonly PluginPath[]): Rechecked {
	return { answer: { kind: "refused", why, plugins: [...new Set(plugins)] }, rollout: undefined };
}
