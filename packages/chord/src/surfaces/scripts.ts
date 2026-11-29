// The current plugin scripts of a client kind (slice 11 §1, decision "Slice 11, P5"): what the server's surface serves
// as a remote object every page and terminal holds. Its state says whether the surface is still building its base or
// which set it built: the base bundle's hash, the combined file of every plugin script, and each plugin's script (and
// stylesheet); a rollout shipping the kind publishes a new set, and each client fetches what changed (a client of
// another base, after the server's restart, starts over).

import { arr, hostKind, lit, obj, opt, remote, type Static, str, union } from "../contracts/index.ts";

/** The server's host kind as the surfaces place their objects: the app kit's server is `Server()`. */
const Server = hostKind("server");

/** One plugin's script of the set: its name, its script's digest and URL, its stylesheet's URL when it has one. */
const ScriptEntry = obj({ name: str(), digest: str(), url: str(), css: opt(str()) });

/** One plugin's script of a set (see `ScriptEntry`). */
export type ScriptEntry = Static<typeof ScriptEntry>;

/**
 * A built set of a client kind's scripts: `base` (the base bundle's hash: a change reloads the client), `combined` (the
 * URL of one file holding every plugin's script, what a fresh client loads), `plugins` (each one's script, in name
 * order).
 */
export const ScriptSet = obj({ base: str(), combined: str(), plugins: arr(ScriptEntry) });

/** A built set of a client kind's scripts (see `ScriptSet`). */
export type ScriptSet = Static<typeof ScriptSet>;

/**
 * Where a client kind's scripts stand: the server's surface still `building` its first base (a client reconnecting to a
 * restarted server may hold this first: nothing to apply), or `built` with its current set.
 */
export const ScriptsState = union([obj({ kind: lit("building") }), obj({ kind: lit("built"), set: ScriptSet })]);

/** Where a client kind's scripts stand (see `ScriptsState`). */
export type ScriptsState = Static<typeof ScriptsState>;

/** The current web scripts (`ScriptsState`), served by the server's web surface to any principal that may load the app. */
export const WebScripts = scriptsContract("chord.web.scripts");

/** The current terminal scripts (`ScriptsState`), served by the server's terminal surface as `WebScripts` is. */
export const TuiScripts = scriptsContract("chord.tui.scripts");

/**
 * The contract of a client kind's current scripts, named `name`: a remote object on the server, its state where the
 * scripts stand. Version 2, a new history base (version 1's state was a set with an empty `base` while building):
 * clients run base code the same server built, so none holds version 1 (an older page learns it is outdated from the
 * base hash before it holds).
 */
function scriptsContract<const N extends string>(name: N) {
	return remote(name, {
		version: 2,
		params: {},
		hostAddress: () => Server(),
		state: { scripts: ScriptsState },
	});
}

/** The contract of a client kind's scripts, as clients hold it (`WebScripts`, `TuiScripts`). */
export type ScriptsContract = typeof WebScripts | typeof TuiScripts;
