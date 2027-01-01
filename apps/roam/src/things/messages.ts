// The things layer's texts people see (decision 65: everything that reaches the UI is a message): the workspace
// ticks' labels, what a denial says to the person denied, and what a refused write says to whoever made it. The server
// builds them as data (`messages.message("notGiven")`) for `deny` and `invalid`; pages render them.
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/pi-roam/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things layer's tests (`test/things/`) import `/v1` first (testing.md).

import { thingsPlugin } from "./plugin.ts";
import type { Rung } from "./rungs.ts";

/** The things layer's messages, by key. */
export const messages = thingsPlugin.messages({
	en: {
		notGiven: "You have no access to this here.",
		// A denied target names nothing: no name, kind or icon of it reaches the page (the hidden-names rule).
		notAvailable: "Not available",
		noView: "Nothing here shows this yet.",
		// A screen names a Selection no plugin registers now (its plugin uninstalled, or not yet loaded).
		selectionUnknown: "This list isn't available.",
		// A `TargetNames` chunk past its bound: the page's hook never sends one.
		targetNamesTooMany: "Too many names asked at once.",
		catchingUp: "This was just updated. Try again in a moment.",
		// A restore under way (`restores.ts`): the Pi takes no change until it is done.
		restoreInProgress: "A restore is in progress: Pi takes no changes until it is done.",
		restoreUnderway: "A restore is already under way.",
		// A session opened after Pi's code changed under the running server (`worker-contracts.ts`).
		restartToContinue: "Pi was updated while it was running. Restart Pi to use this session.",
		// A failure with no words of its own that can't be made text either (`useErrorText`): a call still says it failed.
		unknownError: "Something went wrong.",
		// A place that shows what another plugin gives and can't (`plugin-wait.ts`), to an owner and to anyone else. Here in a
		// version that isn't served: the plugin's title and its version ("": one of Pi Roam's own).
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`This needs another version of ${title}${version === "" ? "" : ` (${version} is installed)`}. ${owner ? "Update" : "Ask an owner to update"} ${title}, or the plugin that shows this.`,
		// The same one step further: what `title` serves waits for another plugin's version itself.
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title} needs another version of a plugin it uses. ${owner ? "Update your plugins." : "Ask an owner to update the plugins."}`,
		pluginMissing: (title: string, owner: boolean) =>
			`This needs ${title}, which isn't installed. ${owner ? "Install it to use this." : "Ask an owner to install it."}`,
		pluginOff: (title: string, owner: boolean) =>
			`This needs ${title}, which is turned off. ${owner ? "Turn it on to use this." : "Ask an owner to turn it on."}`,
		// A thing an agent's tool can't open by id: gone, of another kind, or no role where it is (one text for all).
		notReachable: "This can't be reached from here.",
		tickPresent: "Present",
		tickRequest: "Request",
		tickMake: "Make",
		tickMove: "Move",
		tickHide: "Disable",
		tickRename: "Rename",
		tickShare: "Share",
		tickSetHome: "Set the home for everyone",
		tickChange: "Manage the group",
		requestPlaceUnavailable: "The workspace is unavailable.",
		requestAskerUnavailable: "The person asking is no longer available.",
		requestSessionUnavailable: "The session asking is no longer available.",
		requestTypeUnavailable: "The request type is unavailable.",
		requestLifetime: "The request can't stay open that long.",
		requestRecipients: "One or more recipients may not answer this request.",
		requestNobody: "Nobody may answer this request.",
		requestQuorum: "This request needs more answers than there are recipients.",
		requestSettled: "This request is already settled.",
		requestExpired: "This request has expired.",
		requestNotReadable: "This request is no longer available.",
		requestInputInvalid: "The request input isn't valid.",
		requestAnswerInvalid: "The answer isn't valid.",
		requestChooseAnswer: "Choose one of the offered answers.",
		notOffered: "This person can't be added here: give them a role in a place you share first, or invite them.",
		groupNotOffered: "This roster group isn't available for new access. Choose another recipient.",
		markBelow: "A newer value was already saved here.",
		groupNotManaged: "This group's members are changed by its manager, not here.",
		ownersOnly: "Only an owner can do this.",
		ownerNotRemoved: "Owners can't be removed here.",
		personPluginManaged: "This person is managed by a plugin.",
		personLocallyManaged: "This person is managed in Pi.",
		machineOwnerStays: "This Pi's own owner stays an owner: the owner link signs in as them.",
		fromAboveOnly: "Only inherited things can be disabled or enabled here.",
		// Target §11: a workspace whose agents hold a role outside it stays Private until those rows are gone.
		staysPrivate: "This stays Private while its agents have a role outside it.",
		ownerRow: "An owner's role in Global comes with being an owner: it can't be changed here.",
		roleUnknown: "This role isn't offered here.",
		noRoleThere: "They have no role here: give them one first.",
		linkNotShown:
			"Whom this link brought can't be shown now (someone is still signing in with it, or its thing is gone): revoke it without removing people.",
		leafHoldsNoWorkspaces: "This holds no workspaces.",
		appliesOnlyBelow: "This only applies to workspaces made below it, and this place holds none.",
		mayNotMake: "You may not make this here.",
		makePeopleOnly: "Only people make this: ask a person.",
		makeAgentsNoUse: "Agents can't use this kind, so they don't make it.",
		needsViewer: "This needs Viewer here.",
		needsParticipant: "This needs Participant here.",
		needsEditor: "This needs Editor here.",
		needsAdmin: "This needs Admin here.",
		// An agent making a Private workspace without Admin at its parent (target §11, "Making Private").
		makePrivateNeedsAdmin: "Agents make this Private only where they are Admin.",
		// An elevation approved with an end already past (target §11, "Elevations").
		elevationEnded: "Pick an end that lies ahead.",
		oneHere: "This place already has one: edit it.",
		notWorkspaceBelow: "This isn't a workspace below this one.",
		stillMaking: "This is still being set up. Try again in a moment.",
		restoreFromNearest: "Restore this from the nearest workspace above it that isn't archived.",
		mayNotMove: "To move this you need Move here and where it is now, and to be its Admin.",
		mayNotMoveWorkspace: "To move this you need Move where it is now and where it goes, and to be its Admin.",
		notMovedHere: "This kind of workspace can't go here.",
		moveIntoItself: "A workspace can't move into itself or a workspace below it.",
		makeRefused: "This couldn't be made: something changed meanwhile. Try again.",
		// A thing server code keeps with a key (`keyed-make.ts`) whose id an archived thing holds.
		keptArchived: "This is archived. Restore it to use it again.",
		fixedStays: "This belongs to its workspace: it can't be removed or moved.",
		// A thing kept from a config file (`kept.ts`): removed or moved only by editing the file, worded by its layer.
		keptStaysPi: (file: string) => `Set in this Pi's ${file}. Edit the file to change or remove it.`,
		keptStaysAdmin: (file: string) => `Set by this machine's administrator in ${file}.`,
		keptStaysOrganization: (file: string) => `Set by your organization in ${file}.`,
		// A keeper's write decided from a state of its config file that changed meanwhile: the newer state decides.
		staleConfig: "Its config file changed meanwhile: the newer state applies.",
		keptOtherwise: "Another thing already has this id: it isn't kept from this file.",
		keptChanged: "This is no longer kept from this file.",
		requirementLost: "This couldn't be made: something it needs is no longer available to you. Try again.",
		aThing: "A thing",
		workspaces: "Workspaces",
		// The root workspace as people read it (its stored name is no one's to read, `names.ts` `place`).
		root: "Global",
		anAgent: "an agent",
		groupOutsideSubtree: "This group belongs to another workspace: it can be used only there and below it.",
		notHere: "This isn't here.",
		close: "Close",
		// Device policy (`policy.ts`): `by` is the layer that refuses ("admin", "organization", "pi"; "" none named).
		policyNoMake: (by: string): string =>
			by === "organization"
				? "Your organization's policy doesn't allow making this."
				: "Device policy doesn't allow making this.",
		policyNotListed: (by: string): string =>
			by === "organization"
				? "Your organization's policy only allows what its files list."
				: "Device policy only allows what its files list.",
		policyNotAllowed: (by: string): string =>
			by === "organization" ? "Not allowed by your organization's policy" : "Not allowed by device policy",
		policyBeingChecked: "Being checked",
		policyInvalid: (by: string): string =>
			by === "organization"
				? "Your organization's policy for this can't be applied, so it isn't available."
				: "Device policy for this can't be applied, so it isn't available.",
		policyGone: "This is gone.",
		policyUnregistered: "Not available while its plugin isn't loaded.",
		policyLocked: (by: string): string =>
			by === "pi"
				? "Set in pi.json"
				: by === "organization"
					? "Set by your organization's policy"
					: "Set by device policy",
		policyUnavailable: "The policy isn't applied yet. Try again in a moment.",
		policyNotAppliedHere: "Not applied here",
		policyBeingApplied: "Being applied",
		policyNotApplied: (by: string): string =>
			by === "pi"
				? "pi.json can't be applied"
				: by === "organization"
					? "Your organization's policy can't be applied"
					: "Device policy can't be applied",
		policyLayerUnreadable: (by: string): string =>
			by === "organization"
				? "Your organization's policy can't be read: what it restricts isn't available."
				: "Device policy can't be read: what it restricts isn't available.",
		policyBadMatcher: "Not a web address with a host: the kind isn't available.",
		policyWorkspaceKind: "Workspace kinds can't be restricted.",
		policyNotRestrictable: "This kind can't be restricted.",
		// A seeded kind's values and lock from the files (`policy-values.ts`), value-free.
		policyValueNotSeeded: "Values and locks are only for a kind Pi keeps one thing of.",
		policyNoSuchField: "This kind has no such field.",
		policyFieldInvalid: "Not a valid value for this field.",
		policyNoLock: "This kind takes values, no lock.",
		policyNotAThing: 'Not a thing\'s name: write "<kind>:<key>" or "<kind>".',
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "Set by device policy instead."
				: by === "organization"
					? "Set by your organization's policy instead."
					: "Set in pi.json instead.",
		policyPushUnanswered: "The push didn't finish.",
		policyPushFailed: "The push failed. It is tried again.",
		// Why a lock from the files isn't in force (`policy-push.ts`, `policy-locks.ts`), value-free.
		policyLockWaiting: (seed: string): string => `Waiting for ${seed}`,
		policyLockFieldFailed: (field: string): string => `${field} can't be applied`,
		policyLockNotHeld: "The store doesn't hold the locked value.",
		policyLockFailed: "It couldn't be applied.",
		policyNeedsRuns: (field: string): string =>
			`This kind can only be kept from being made: nothing to ${field === "deny" ? "deny" : "allow"}, so it isn't available.`,
		policyKept: (by: string): string =>
			by === "pi"
				? "Kept by pi.json."
				: by === "organization"
					? "Kept by your organization's policy."
					: "Kept by device policy.",
		policyKeptInside: (by: string): string =>
			by === "pi"
				? "Something in it is kept by pi.json: move it out first."
				: by === "organization"
					? "Something in it is kept by your organization's policy: move it out first."
					: "Something in it is kept by device policy: move it out first.",
		// A rename refused (the title renamed in place, `thing-title.tsx`).
		renameFailed: (why: string) => `That didn't work: ${why}`,
		// A shared text's refusals (`thing-text.ts`).
		textTooLong: "The text would be longer than it may be.",
		// An agent's caret in a shared text (`TextEditor`): agents have no name of their own there.
		textUnconfirmed: "Edits made while this page was away for long couldn't be confirmed and weren't kept.",
		textSplitsCharacter: "A replacement would split a character.",
		textMoved: "The text was reorganized meanwhile: try again.",
		textAgent: "Agent",
		textNotFound: "A replacement's text isn't in the text.",
		textNotUnique: "A replacement's text is in the text more than once.",
	},
});

/** The message key a refusal of the things layer carries (its `invalid`'s or `forbidden`'s details), if any. */
export function refusalKey(error: unknown): unknown {
	// Any thrown value: the layer's own refusals carry their message as their details (`invalid`'s third argument).
	return (error as { readonly details?: { readonly message?: { readonly key?: unknown } } } | undefined)?.details
		?.message?.key;
}

/**
 * The message of a write below the rung it needs (a make, `make.ts`; a hide, move or removal a kind's `placeAtLeast`
 * asks, `checks.ts`): one per rung, each worded whole (translations name the rung).
 */
export const NEEDS_RUNG = {
	viewer: "needsViewer",
	participant: "needsParticipant",
	editor: "needsEditor",
	admin: "needsAdmin",
} as const satisfies Readonly<Record<Rung, string>>;
