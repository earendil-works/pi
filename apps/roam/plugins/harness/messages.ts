// The harness plugin's texts people see: the refusals a person or an agent can cause on a session's worker, the
// agents' tool cards, the agent tools' heading and code mode's Settings.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { harnessPlugin } from "./plugin.ts";

/** The harness plugin's texts, by key. */
export const messages = harnessPlugin.messages({
	en: {
		workEnded: "This session was archived or deleted, so its work ended.",
		// The heading a place's Settings groups every kind giving the agents tools under.
		agentTools: "Agent tools",
		// A tool switches kind's ticks and Settings (`toolSwitches`, `switchesPage`).
		tickSwitchesRead: "See which tools are on",
		tickSwitchesUse: "Use the tools that are on",
		tickSwitchesEdit: "Switch tools on and off",
		switchesSelection: "Tool selection",
		switchesManage: "Agents pick their own tools",
		switchesManageLine:
			"Where a person made them Admin, agents can switch these tools on or off, including ones turned off here.",
		placesTitle: "Places and things",
		// The places and things tools' Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		placesNote:
			"Agents can find, rename, move, archive or delete places and things. They can show things to people in the session, ask questions or request a role. Where they are Admin, they can disable inherited things, grant roles and create invite links and groups.",
		placesAccess: "Roles and privacy",
		placesLinks: "Invite links",
		placesMembership: "Groups",
		placesHidden: "Disabled here: agents here and below get no tools for places and things.",
		placesFind: "Find and show",
		placesOrganize: "Organize",
		placesQuestions: "Questions and requests",
		placesThings: "List things",
		placesWorkspaces: "List places",
		placesOpen: "Show things to people",
		placesOpenLine: "They open beside the conversation.",
		placesRename: "Rename",
		placesRenameLine: "The session, a place or a thing.",
		placesRemove: "Delete places and things",
		placesRemoveLine: "Deleted places and things can't be restored.",
		placesArchive: "Archive places",
		placesRestore: "Restore archived places",
		placesArchived: "List archived places",
		placesMove: "Move places and things",
		placesPreviewMove: "Preview a move",
		placesPreviewMoveLine: "Shows the effects without moving anything.",
		placesHide: "Disable inherited things",
		placesHideLine: "Only where they are Admin.",
		placesShowThings: "Turn Inherit things on or off",
		placesShowThingsLine: "Only where they are Admin.",
		placesRoles: "See who has a role",
		placesCandidates: "Find who to give a role to",
		placesSetRole: "Give roles",
		placesSetRoleLine:
			"Only where they are Admin. Giving another session's agents a role elsewhere makes that session Private.",
		placesSetRoleExtra: "Give plugin roles",
		placesUnsetRole: "Set roles back to inherited",
		placesSetPrivate: "Make places Private",
		placesPreviewPrivate: "Preview Private",
		placesPreviewPrivateLine: "Shows the effects without changing anything.",
		placesInvite: "Make invite links",
		placesInviteLine: "Whoever opens one gets the role it gives.",
		placesPreviewInvite: "Preview an invite",
		placesPreviewInviteLine: "Shows the effects without changing anything.",
		placesInvites: "List invite links",
		placesInviteLink: "Show an invite link again",
		placesRevokeInvite: "Revoke invite links",
		placesGroups: "List groups",
		placesGroup: "See a group's members",
		placesMakeGroup: "Make groups",
		placesRenameGroup: "Rename groups",
		placesRemoveGroup: "Delete groups",
		placesRemoveGroupLine:
			"This can't be undone. The roles given to the groups are removed; their members keep their own roles.",
		placesAddMember: "Add group members",
		placesRemoveMember: "Remove group members",
		placesAsk: "Ask people questions",
		placesAskElevation: "Ask for Admin",
		placesAskElevationLine: "Nothing changes until an Admin approves. The Admin chooses how long it lasts.",
		placesDropElevation: "Give up Admin",
		placesRequest: "Ask people to make a thing",
		placesRequestSchema: "Check request fields",
		placesRequests: "List requests",
		placesWithdraw: "Withdraw requests",
		codemodeTitle: "Code mode",
		// What hiding code mode from above means at a place (`thingPage`'s `hiddenLine`).
		codemodeHidden: "Disabled here: agents here and below get no code mode.",
		tickCodemodeRead: "See whether code mode is on",
		tickCodemodeUse: "Use code mode when it is on",
		tickCodemodeEdit: "Turn code mode on or off and change its output limit",
		codemodeNote: "Agents write scripts to use several tools in one step and return only the results they need.",
		codemodeSwitch: "Use tools in scripts",
		codemodeSwitchLine:
			"Most tools can only be used in scripts. When this is off, agents keep only the tools they call directly.",
		codemodeBudget: "Default output limit",
		codemodeBudgetLine: "Agents can request a different limit for each script.",
		tokens: (count: number) => `${formatNumber(count)} tokens`,
		// The things tools' cards: a call's words, a name it was given placed by the language; a run's summary's part
		// as it reads first among the parts or later ("Archived 2", "…, archived 2").
		cardArchivedPlace: "Archived a place",
		cardArchivedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Archived" : "archived"} ${count === 1 ? "one" : formatNumber(count)}`,
		cardArchiving: "Archiving",
		cardMovedPlace: "Moved a place",
		cardMovedThing: "Moved a thing",
		cardMovedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Moved" : "moved"} ${count === 1 ? "one" : formatNumber(count)}`,
		cardMoving: "Moving",
		cardRemovedPlace: "Deleted a place",
		cardRemovedThing: "Deleted a thing",
		cardRemovedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Deleted" : "deleted"} ${count === 1 ? "one" : formatNumber(count)}`,
		cardRemoving: "Deleting",
		cardRenamed: (name: string) => `Renamed to “${name}”`,
		cardRenamedNameless: "Renamed",
		cardRenamedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Renamed" : "renamed"} ${count === 1 ? "once" : `${formatNumber(count)} times`}`,
		cardRenaming: (name: string) => `Renaming to “${name}”`,
		cardRenamingNameless: "Renaming",
		cardRestoredPlace: "Restored a place",
		cardRestoredTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Restored" : "restored"} ${count === 1 ? "one" : formatNumber(count)}`,
		cardRestoring: "Restoring",
		cardShowed: "Showed a thing",
		itemShown: "Shown",
		cardShowedSomething: "Showed something",
		cardShowedThings: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Showed" : "showed"} ${count === 1 ? "a thing" : `${formatNumber(count)} things`}`,
		cardShowing: "Showing a thing",
		cardSetRole: "Set a role",
		cardRemovedRole: "Removed a role here",
		cardUnsetRole: "Set a role back to inherited",
		cardSettingRole: "Changing a role",
		cardSetRoles: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Changed" : "changed"} ${count === 1 ? "a role" : `${formatNumber(count)} roles`}`,
		cardGavePluginRole: (role: string) => `Gave the plugin role ${role}`,
		cardGaveAPluginRole: "Gave a plugin role",
		cardTookPluginRole: (role: string) => `Took the plugin role ${role}`,
		cardTookAPluginRole: "Took a plugin role",
		cardMadePrivate: "Made a place Private",
		cardOpenedPlace: "Made a place no longer Private",
		cardChangingPrivate: "Changing privacy",
		cardChangedPrivate: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Changed" : "changed"} privacy${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardMadeInvite: "Made an invite link",
		cardMadeNamedInvite: (name: string) => `Made the invite link “${name}”`,
		cardMakingInvite: "Making an invite link",
		cardMadeInvites: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Made" : "made"} ${count === 1 ? "an invite link" : `${formatNumber(count)} invite links`}`,
		cardRevokedInvite: "Revoked an invite link",
		cardRevokingInvite: "Revoking an invite link",
		cardRevokedInvites: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Revoked" : "revoked"} ${count === 1 ? "an invite link" : `${formatNumber(count)} invite links`}`,
		cardMadeGroup: (name: string) => `Made the group “${name}”`,
		cardMadeAGroup: "Made a group",
		cardMakingGroup: "Making a group",
		cardRenamedGroup: (name: string) => `Renamed a group to “${name}”`,
		cardRenamedAGroup: "Renamed a group",
		cardRemovedGroup: "Deleted a group",
		cardAddedMember: "Added a member to a group",
		cardRemovedMember: "Took a member out of a group",
		cardChangingGroup: "Changing a group",
		cardChangedGroups: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Changed" : "changed"} a group`
				: `${place === "first" ? "Changed" : "changed"} groups ${formatNumber(count)} times`,
		cardHidHere: "Disabled an inherited thing here",
		cardShowedHere: "Enabled an inherited thing here",
		cardQuietPlace: "Turned Inherit things off",
		cardShowsThings: "Turned Inherit things on",
		cardHiding: "Changing what is inherited",
		cardHidTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Changed" : "changed"} what is inherited${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
	},
});
