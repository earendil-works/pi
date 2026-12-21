// The place source test plugin's contract: two place folders sources (`SourceA`, contributed while a test asks;
// `SourceB`, always) and the control a test drives them with: each source's folders, failed, or ended, and how many of
// their objects are live.

import {
	arr,
	bool,
	int,
	type KindName,
	lit,
	method,
	obj,
	oneOf,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { PLACE_FOLDERS_SOURCE } from "@earendil-works/pi-roam/v1/server/files";
import { placeSourcePlugin } from "./plugin.ts";

/** What a source answers now: these folders, a failure (it recovers at the next folders), or its end for good. */
export const Mode = union([
	obj({ kind: lit("folders"), folders: arr(str()) }),
	obj({ kind: lit("failed") }),
	obj({ kind: lit("ended") }),
]);

/** What a source answers now (see `Mode`). */
export type Mode = Static<typeof Mode>;

/** Which source: `a` (contributed while a test asks) or `b` (always). */
export const Which = oneOf("a", "b");

/** The control: each source's mode, whether `a` is contributed, and how many source objects are live. */
export const Control = placeSourcePlugin.local("control", {
	version: 1,
	params: {},
	members: {
		a: Mode,
		b: Mode,
		contributed: bool(),
		live: int({ min: 0 }),
		/** Sets source `source`'s mode. */
		set: method(obj({ source: Which, mode: Mode })),
		/** Contributes source `a` (`on`), or withdraws it. */
		contribute: method(obj({ on: bool() })),
		/** A source object went live, or ended. */
		opened: method(obj({})),
		closed: method(obj({})),
	},
});

/** The two sources: a local of `PLACE_FOLDERS_SOURCE`'s shape each. */
export const SourceA = placeSourcePlugin.local("place-folders-a", PLACE_FOLDERS_SOURCE);
export const SourceB = placeSourcePlugin.local("place-folders-b", PLACE_FOLDERS_SOURCE);

/** Their workspace kinds as their entries name them (no workspace has them: every source is asked for every place). */
// A test plugin's own names, made where they come in: kind names of this plugin.
export const KIND_A = "roam-test-place-source.a" as KindName;
export const KIND_B = "roam-test-place-source.b" as KindName;
