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
		// A denied target names nothing: no name, kind or icon of it reaches the page (the hidden-names rule).
		notAvailable: "Not available",
		noView: "Nothing here shows this yet.",
		// A screen names a Selection no plugin registers now (its plugin uninstalled, or not yet loaded).
		selectionUnknown: "This list isn't available.",
		selectionOwners: "Only an owner may see this list.",
		catchingUp: "This was just updated. Try again in a moment.",
		tickNotFor: (tick: string, party: string) => `${tick} cannot be given to ${party}.`,
		// No workspace named: the person may not be present where the thing is linked (decision 96).
		belowLink: "Ticks are given where this is linked; here they can only be taken away.",
		tickPresent: "Present",
		tickMake: "Make",
		tickLink: "Link",
		tickHide: "Hide",
		tickRename: "Rename",
		tickManagePeople: "Manage people",
		tickManageTicks: "Manage ticks",
		tickSetHome: "Set the home for everyone",
		tickChange: "Change members",
		notOffered: "This person can't be added here: put them in a workspace you share first, or invite them.",
		markBelow: "A newer value was already saved here.",
		groupNotManaged: "This group's members are changed by its manager, not here.",
		mayNotLink: "To link this here you need Link here and where it comes from above.",
		notLinkedHere: "This is not linked here.",
		fromAboveOnly: "Only what comes from above can be hidden here; unlink what is linked here.",
		leafHoldsNoWorkspaces: "This holds no workspaces.",
		mayNotMake: "You may not make this here.",
		notMadeHere: "This kind of workspace can't be made here.",
		oneHere: "There is one here already.",
		lastLink: "This is its last place now: removing it here deletes it.",
		notWorkspaceBelow: "This is not a workspace below this one.",
		stillMaking: "This is still being set up. Try again in a moment.",
		restoreFromNearest: "Restore this from the nearest workspace above it that isn't archived.",
		mayNotMove: "To move this you need Link here and where it is now.",
		mayNotMoveWorkspace: "To move this you need Link where it is now and where it goes.",
		notMovedHere: "This kind of workspace can't go here.",
		moveIntoItself: "A workspace can't move into itself or a workspace below it.",
		makeRefused: "This could not be made: something changed meanwhile. Try again.",
		fixedHereOnly: "This belongs to its workspace: it can't be linked anywhere else.",
		fixedStays: "This belongs to its workspace: it can't be removed or moved.",
		requirementLost: "This could not be made: something it needs is no longer available to you. Try again.",
		modelNotOffered: "This could not be made: its model is not offered here any more. Choose another.",
		aThing: "A thing",
		workspaces: "Workspaces",
		pi: "Pi",
		plainWorkspace: "Workspace",
		anAgent: "an agent",
		groupOutsideSubtree: "This group belongs to another workspace: it can be used only there and below it.",
		guestsCapped: "Guests get no more than Everyone here has.",
		guestsOut: "Guests were taken out of here, so a guest link can't work.",
		managementToNamed:
			"Managing people and ticks goes to a person, a group or one session's agent, not to all agents.",
		ownerManageTicks: "An owner's Manage ticks can't be taken away.",
		notHere: "This is not here.",
		whoMayNeedsManage: "Changing this needs Manage ticks here.",
		whoMayVetoed: "Withheld for agents.",
		whoMayMaker: "Given as maker.",
		whoMayDefault: "Kind default.",
		whoMayGuestDefault: "A guest's default.",
		whoMayOther: "Given by another source.",
		whoMayOwner: "Given to owners.",
		whoMayEveryone: "Given to Everyone here.",
		whoMayAgents: "Given to all agents.",
		whoMayGroup: (group: string) => `Given to ${group}.`,
		whoMayTick: (tick: string) => `Given by ${tick}.`,
		makeRetired: "Nothing installed makes this any more: its grant can only be removed.",
		close: "Close",
	},
});
