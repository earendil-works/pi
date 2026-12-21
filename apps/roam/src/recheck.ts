// Check again on one plugin folder (target §21, "Plugins"): a targeted apply of the folder and the folders claiming
// its name, taken through the change queue (`PluginChanges.recheck`), so a fixed manifest loads without shipping any
// other pending edit.
//
// What it takes is the folder's scope on the rows judged now (`PluginRows.scopeOf` of the name it claims, else
// `folderScope`, the folder alone): a name that moved to another folder since it was applied, two folders claiming it,
// a copy the Pi's own shadows, or a folder no longer listed is refused with why, nothing built (a full Apply delivers
// those). The scope's capture goes with the apply's context to the selection's hook (`captured-identity.ts`, as a
// switch's does): the discovery it judges must give the same folders, else it is refused before anything is built and
// Check again answers `moved`.

import type { Context } from "@earendil-works/chord/context";
import type { PluginName, PluginPath, PluginRowKey, RecheckAnswer } from "@earendil-works/pi-roam/v1";
import type { AppliedRollout } from "./applying.ts";
import { type CaptureTarget, capture, captureMoved, withCaptured } from "./captured-identity.ts";
import type { Loaded } from "./plugin-changes.ts";

/**
 * Check again answered, with its rollout when one ran and the name it took (what the queue may pay debts of: a
 * rollout of one folder proves nothing of another plugin or of a whole repository).
 */
export type Rechecked = {
	readonly answer: RecheckAnswer;
	readonly rollout: AppliedRollout | undefined;
	readonly name: PluginName | undefined;
};

/** Checks the folder `key` names again (the file's head), working in `own` from its turn on. */
export async function recheck(key: PluginRowKey, loaded: Loaded, own: Context): Promise<Rechecked> {
	const rows = loaded.rows();
	// The folder alone first: not listed, shadowed or moved is refused as it is.
	const alone = rows.folderScope(key.plugin, key.root);
	if (alone === undefined) return refused("gone", [key.plugin]);
	if (alone.kind === "refused") return refused(alone.why, alone.plugins);
	// A folder claiming a name (its manifest's, or its last readable one's) is checked by that name: every folder
	// claiming it with it.
	const name = alone.winner.name ?? undefined;
	const target: CaptureTarget = name === undefined ? { kind: "folder", key } : { kind: "name", name };
	const captured = capture([target], rows);
	if (captured.kind === "refused") return refused(captured.why, captured.plugins);
	const taken = new Set<PluginPath>(
		captured.identity.targets.flatMap(({ winner, claimants }) => [
			winner.plugin,
			...claimants.map(({ plugin }) => plugin),
		]),
	);
	try {
		const rollout = await loaded.applying.applyOnly(
			{ kind: "recheck", plugins: name === undefined ? [] : [name] },
			// Chord names the plugins it asks about: a plugin's Chord name enters Pi Roam here.
			(chord) => taken.has(chord as PluginPath),
			withCaptured(captured.identity, own),
		);
		return { answer: { kind: "applied", seq: rollout.record.seq }, rollout, name };
	} catch (error) {
		if (captureMoved(error)) return refused("moved", [...taken]);
		throw error;
	}
}

/** A refused Check again, nothing built. */
function refused(why: Extract<RecheckAnswer, { kind: "refused" }>["why"], plugins: readonly PluginPath[]): Rechecked {
	return { answer: { kind: "refused", why, plugins: [...new Set(plugins)] }, rollout: undefined, name: undefined };
}
