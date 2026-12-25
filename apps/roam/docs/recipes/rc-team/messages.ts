// The team plugin's texts people read.

import { teamPlugin } from "./plugin.ts";

export const messages = teamPlugin.messages({
	en: {
		team: "Team",
		board: "Board",
		overview: "Overview",
		home: "Teams",
		tickRead: "Read",
		tickEdit: "Edit",
		newDocument: "New document",
		documents: "Documents",
		noDocuments: "No documents yet.",
		name: "Name",
		make: "Make",
		more: "More",
		loading: "Loading…",
		invite: "Invite",
		hub: "Hub",
		pickOne: (hub: string) => `${hub}: pick a team.`,
		noHub: "No hub here.",
		settings: "Settings",
		badge: "Badge",
		sessions: "Sessions",
		chip: "Team",
		moveTo: "Move to…",
		opensOnBoard: "Open on its board there",
		noRename: "You may no longer change what this team opens with.",
		teams: "Teams",
		openBoard: "Open its board",
		onTheWay: "On the way",
		motd: "Message of the day",
		noMotd: "No message today.",
	},
});
