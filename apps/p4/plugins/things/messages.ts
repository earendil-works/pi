// The things plugin's texts people see (decision 65: everything that reaches the UI is a message): the workspace
// ticks' labels, what a denial says to the person denied, and what a refused write says to whoever made it. The server
// builds them as data (`messages.message("notGiven")`) for `deny` and `invalid`; pages render them.
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/p4/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things plugin's own tests import `/v1` first (testing.md).

import { thingsPlugin } from "./plugin.ts";

/** The things plugin's messages, by key. */
export const messages = thingsPlugin.messages({
	en: {
		notGiven: "You have no access to this here.",
		// A denied target names nothing: no name, kind or icon of it reaches the page (the hidden-names rule).
		notAvailable: "Not available",
		noView: "Nothing here shows this yet.",
		// A screen names a Selection no plugin registers now (its plugin uninstalled, or not yet loaded).
		selectionUnknown: "This list isn't available.",
		selectionOwners: "Only an owner may see this list.",
		catchingUp: "This was just updated. Try again in a moment.",
		// A thing an agent's tool can't open by id: gone, of another kind, or no role where it is (one text for all).
		notReachable: "This can't be reached from here.",
		tickPresent: "Present",
		tickMake: "Make",
		tickMove: "Move",
		tickHide: "Hide",
		tickRename: "Rename",
		tickManagePerson: "Remove and sign out",
		tickShare: "Share",
		tickSetHome: "Set the home for everyone",
		tickChange: "Change members",
		notOffered: "This person can't be added here: give them a role in a place you share first, or invite them.",
		markBelow: "A newer value was already saved here.",
		groupNotManaged: "This group's members are changed by its manager, not here.",
		ownersOnly: "Only an owner can do this.",
		ownerNotRemoved: "Owners can't be removed or signed out here.",
		fromAboveOnly: "Only what comes down from above can be hidden or shown here.",
		overrideNotHidden: "This can't be hidden: make your own here instead (Override here).",
		// Target §11: a session whose agents hold a role outside it stays Private until those rows are gone.
		staysPrivate: "This stays Private while its agents have a role outside it.",
		ownerRow: "The owner's role in Pi comes with being an owner: it can't be changed here.",
		leafHoldsNoWorkspaces: "This holds no workspaces.",
		mayNotMake: "You may not make this here.",
		makePeopleOnly: "Only people make this: ask a person.",
		makeAgentsNoUse: "Agents can't use this kind, so they don't make it.",
		makeOneHere: "This place already has one: edit it.",
		makeNeedsViewer: "This needs Viewer here.",
		makeNeedsParticipant: "This needs Participant here.",
		makeNeedsEditor: "This needs Editor here.",
		makeNeedsAdmin: "This needs Admin here.",
		oneHere: "This place already has one: edit it.",
		notWorkspaceBelow: "This is not a workspace below this one.",
		stillMaking: "This is still being set up. Try again in a moment.",
		restoreFromNearest: "Restore this from the nearest workspace above it that isn't archived.",
		mayNotMove: "To move this you need Move here and where it is now.",
		mayNotMoveWorkspace: "To move this you need Move where it is now and where it goes.",
		notMovedHere: "This kind of workspace can't go here.",
		moveIntoItself: "A workspace can't move into itself or a workspace below it.",
		makeRefused: "This could not be made: something changed meanwhile. Try again.",
		fixedStays: "This belongs to its workspace: it can't be removed or moved.",
		requirementLost: "This could not be made: something it needs is no longer available to you. Try again.",
		modelNotOffered: "This could not be made: its model is not offered here any more. Choose another.",
		aThing: "A thing",
		workspaces: "Workspaces",
		pi: "Pi",
		plainWorkspace: "Workspace",
		anAgent: "an agent",
		groupOutsideSubtree: "This group belongs to another workspace: it can be used only there and below it.",
		notHere: "This is not here.",
		close: "Close",
		// A rename refused (the title renamed in place, `thing-title.tsx`).
		renameFailed: (why: string) => `That didn't work: ${why}`,
	},
});
