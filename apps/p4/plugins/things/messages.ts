// The things plugin's texts people see (decision 65: everything that reaches the UI is a message): the workspace
// ticks' labels, what a denial says to the person denied, and what a refused write says to whoever made it. The server
// builds them as data (`messages.message("notGiven")`) for `deny` and `invalid`; pages render them.
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/p4/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things plugin's own tests import `/v1` first (testing.md).

import { defineMessages } from "@earendil-works/p4/v1";

/** The things plugin's messages, by key. */
export const messages = defineMessages("things", {
	en: {
		notGiven: "You have no access to this here.",
		catchingUp: "This was just updated. Try again in a moment.",
		tickNotFor: (tick: string, party: string) => `${tick} cannot be given to ${party}.`,
		// No workspace named: the person may not be present where the thing is linked (decision 96).
		belowLink: "Ticks are given where this is linked; here they can only be taken away.",
		tickLink: "Link",
		tickHide: "Hide",
		tickRename: "Rename",
		tickManagePeople: "Manage people",
		tickManageTicks: "Manage ticks",
		tickChange: "Change members",
		notOffered: "This person can't be added here: put them in a workspace you share first, or invite them.",
		groupNotManaged: "This group's members are changed by its manager, not here.",
		mayNotLink: "To link this here you need Link here and where it comes from above.",
		notLinkedHere: "This is not linked here.",
		fromAboveOnly: "Only what comes from above can be hidden here; unlink what is linked here.",
		leafHoldsNoWorkspaces: "This holds no workspaces.",
		aThing: "A thing",
		workspaces: "Workspaces",
		pi: "Pi",
		plainWorkspace: "Workspace",
		anAgent: "an agent",
	},
});
