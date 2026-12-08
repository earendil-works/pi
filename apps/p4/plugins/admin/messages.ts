// Super Admin's texts (decision 65): the app's title, the tree's groups and rows, the actions and their confirms, the
// tabs and the Plugins tab.

import { adminPlugin } from "./plugin.ts";

/** Super Admin's messages, by key. */
export const messages = adminPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Super Admin",
		superAdmin: "Super Admin",
		tree: "Tree",
		plugins: "Plugins",
		archived: "Archived",
		fromAbove: "From above",
		people: "People",
		expand: (name: string) => `Expand ${name}`,
		collapse: (name: string) => `Collapse ${name}`,
		actions: (name: string) => `Actions for ${name}`,
		hiddenMark: "hidden",
		owner: "Owner",
		fixed: "Part of its workspace",
		anAgent: "an agent",
		more: "More",
		loading: "Loading",
		notAvailable: "Not available",
		noView: "No view shows this yet.",
		nothingOpen: "Open something from the tree.",
		open: "Open",
		openTab: (name: string) => `Open ${name}`,
		openIn: (app: string) => `Open in ${app}`,
		newThing: "New…",
		rename: "Rename…",
		delete: "Delete…",
		archive: "Archive",
		moveTo: "Move to…",
		restore: "Restore",
		share: "Share…",
		invite: "Invite…",
		makeGroup: "Make group…",
		name: "Name",
		groupName: "Group name",
		save: "Save",
		cancel: "Cancel",
		make: "Make",
		confirmDeleteWorkspace: (name: string) =>
			`Delete “${name}”? It goes with everything in it: the workspaces and sessions below, and every thing ` +
			"linked only there, including ones you can't see. Things also linked elsewhere stay there. This can't be undone.",
		confirmDeleteThing: (name: string) => `Delete “${name}”? This was its last place: it goes for everyone.`,
		deleted: (name: string) => `“${name}” was deleted.`,
		view: "View",
		settings: "Settings",
		views: "Views",
		thisTab: "This tab",
	},
});
