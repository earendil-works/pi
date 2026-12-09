// The team plugin's texts people read.

import { teamPlugin } from "./plugin.ts";

export const messages = teamPlugin.messages({
	en: {
		plugin: "Teams",
		team: "Team",
		board: "Board",
		overview: "Overview",
		home: "Teams",
		tickRead: "Read",
		tickEdit: "Edit",
		newNotebook: "New notebook",
		name: "Name",
		make: "Make",
		more: "More",
		loading: "Loading…",
		denied: "You can't open this.",
		invite: "Invite",
		hub: "Hub",
		pickOne: (hub: string) => `${hub}: pick a team.`,
		notAvailable: "This isn't available.",
		noHub: "No hub here.",
		settings: "Settings",
		badge: "Badge",
		sessions: "Sessions",
		chip: "Team",
		moveTo: "Move to…",
		opensOnBoard: "Open on its board there",
		teams: "Teams",
		openBoard: "Open its board",
		motdSection: "Message of the day",
		motdLine: "What people see first here.",
		teamCount: (count: number) => `${count} below`,
	},
});
