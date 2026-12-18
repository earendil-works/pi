// The terminal profile a person last opened a terminal with on each machine, which New opens next there. One keyed
// document per machine, shared by everyone opening terminals there, never listed (so a document, not a table): the
// pane's New picks a profile only in its menu, and opens the last one picked otherwise. A machine with none opens its
// daemon's default (`TerminalProfiles.interactive`). A machine's value stays when the machine goes (this plugin hears of
// no machine's end): one small value per machine a profile was ever picked on, read by nothing then. Server only.

import { type FacetHost, keyed, method, nul, obj, type P4Principal, str, union } from "@earendil-works/p4/v1";
import { MachineId, TerminalProfileId } from "@earendil-works/p4/v1/environments";
import { terminalsPlugin } from "./plugin.ts";

/** A machine's last profile, by its id; `null` before the first pick. */
const Last = obj({ profile: union([str(), nul()]) });

/** Each machine's last profile. */
const LastProfilesDocument = terminalsPlugin.document("last-profiles", {
	schema: Last,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ profile: null }),
	// One small value: each write stores it whole as a new base, so a load replays nothing.
	checkpointWhen: () => true,
});

/** The last profiles and their writes. */
export const LastProfiles = terminalsPlugin.local("last-profiles", {
	version: 1,
	params: {},
	members: {
		/** Machine `key`'s last profile: `get` answers `undefined` until first written. */
		last: keyed(Last),
		/** Records profile `profile` (its id) as machine `machine`'s last. */
		record: method(obj({ machine: MachineId, profile: TerminalProfileId })),
		/** Forgets machine `machine`'s last profile, one it no longer has: New opens its default again. */
		forget: method(obj({ machine: MachineId })),
	},
});

/** Serves `LastProfiles` on `host`. */
export function serveLastProfiles(host: FacetHost<P4Principal>): void {
	host.serve(LastProfiles, (_params, self) => {
		const last = self.document(LastProfilesDocument);
		return {
			last,
			record: ({ machine, profile }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(last, machine)).profile = profile;
					return null;
				}, ctx),
			forget: ({ machine }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(last, machine)).profile = null;
					return null;
				}, ctx),
		};
	});
}
