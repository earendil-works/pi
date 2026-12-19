// The control plugin's texts: what a refused agent reads, and its tools' cards in a transcript.

import { controlPlugin } from "./plugin.ts";

/** The control plugin's texts, by key. */
export const messages = controlPlugin.messages({
	en: {
		noWork:
			"Applying, restarting, switching plugins and changing plugin sources need Work on This device for this session's agents.",
		notStartable: (problems: string) =>
			`Not restarted: the server would not start on the checkout as it is; it keeps running. ${problems}`,
		olderBase:
			"Not restarted: the server runs an older base than its control plugin; it keeps running. Restart it once " +
			"from a terminal on its machine with pi-roam restart.",
		policyRefuses: (problems: string) =>
			`Not restarted: the device policy has a problem the start would refuse, so it keeps running.\n${problems}`,
		cardApplying: "Applying plugin changes",
		cardApplied: "Applied plugin changes",
		cardApplyFailed: "Apply failed",
		cardApplies: (count: number) =>
			count === 1 ? "Applied plugin changes" : `Applied plugin changes ${count} times`,
		cardRestarting: "Restarting the server",
		cardRestarted: "Restarted the server",
		cardRestartFailed: "Restart failed",
		cardRestarts: (count: number) => (count === 1 ? "Restarted the server" : `Restarted the server ${count} times`),
		cardConfigReading: "Reading the configuration",
		cardConfigRead: "Read the configuration",
		cardConfigFailed: "Reading the configuration failed",
		cardConfigReads: (count: number) =>
			count === 1 ? "Read the configuration" : `Read the configuration ${count} times`,
		cardListing: "Listing the plugins",
		cardListed: "Listed the plugins",
		cardListFailed: "Listing the plugins failed",
		cardLists: (count: number) => (count === 1 ? "Listed the plugins" : `Listed the plugins ${count} times`),
		cardErrorsReading: "Reading the page errors",
		cardErrorsRead: "Read the page errors",
		cardErrorsFailed: "Reading the page errors failed",
		cardErrorsReads: (count: number) =>
			count === 1 ? "Read the page errors" : `Read the page errors ${count} times`,
		cardTurningOn: (plugin: string, count: number) =>
			count === 1 ? `Turning on ${plugin}` : `Turning on ${count} plugins`,
		cardTurningOff: (plugin: string, count: number) =>
			count === 1 ? `Turning off ${plugin}` : `Turning off ${count} plugins`,
		cardTurnedOn: (plugin: string, count: number) =>
			count === 1 ? `Turned on ${plugin}` : `Turned on ${count} plugins`,
		cardTurnedOff: (plugin: string, count: number) =>
			count === 1 ? `Turned off ${plugin}` : `Turned off ${count} plugins`,
		cardSwitching: "Switching plugins",
		cardSwitched: "Switched plugins",
		cardSwitchFailed: "Switch failed",
		cardSwitches: (count: number) => (count === 1 ? "Switched plugins" : `Switched plugins ${count} times`),
		cardSourcesReading: "Reading the plugin sources",
		cardSourcesRead: "Read the plugin sources",
		cardSourcesFailed: "Reading the plugin sources failed",
		cardSourcesReads: (count: number) =>
			count === 1 ? "Read the plugin sources" : `Read the plugin sources ${count} times`,
		cardChecking: "Checking for plugin updates",
		cardChecked: "Checked for plugin updates",
		cardCheckFailed: "Checking for plugin updates failed",
		cardChecks: (count: number) =>
			count === 1 ? "Checked for plugin updates" : `Checked for plugin updates ${count} times`,
		cardInstalling: "Installing a plugin",
		cardInstalled: "Installed a plugin",
		cardInstallFailed: "Install failed",
		cardInstalls: (count: number) => (count === 1 ? "Installed a plugin" : `Installed plugins ${count} times`),
		cardRemoving: "Removing a plugin source",
		cardRemoved: "Removed a plugin source",
		cardRemoveFailed: "Removal failed",
		cardRemovals: (count: number) =>
			count === 1 ? "Removed a plugin source" : `Removed plugin sources ${count} times`,
		cardUpdating: "Updating plugins",
		cardUpdated: "Updated plugins",
		cardUpdateFailed: "Update failed",
		cardUpdates: (count: number) => (count === 1 ? "Updated plugins" : `Updated plugins ${count} times`),
		cardRetrying: "Retrying a plugin source",
		cardRetried: "Retried a plugin source",
		cardRetryFailed: "Retry failed",
		cardRetries: (count: number) =>
			count === 1 ? "Retried a plugin source" : `Retried plugin sources ${count} times`,
		cardInstallingSource: (source: string) => `Installing ${source}`,
		cardInstalledSource: (source: string) => `Installed ${source}`,
		cardRemovingSource: (source: string) => `Removing ${source}`,
		cardRemovedSource: (source: string) => `Removed ${source}`,
		cardUpdatingSource: (source: string) => `Updating ${source}`,
		cardUpdatedSource: (source: string) => `Updated ${source}`,
		cardRetryingSource: (source: string) => `Retrying ${source}`,
		cardRetriedSource: (source: string) => `Retried ${source}`,
		cardMaking: "Making a new plugin",
		cardMade: "Made a new plugin",
		cardMakeFailed: "Making the plugin failed",
		cardMakes: (count: number) => (count === 1 ? "Made a new plugin" : `Made ${count} new plugins`),
		itemPluginChanges: "Plugin changes",
		itemServer: "The server",
		itemApplied: "Applied",
		itemRestarted: "Restarted",
		itemOn: "On",
		itemOff: "Off",
		itemInstalled: "Installed",
		itemRemoved: "Removed",
		itemUpdated: "Updated",
		itemRetried: "Retried",
		itemAllSources: "Every plugin source",
		itemSource: "A plugin source",
		itemWorking: "Working on it",
		itemFailed: "Failed",
		itemPlugins: "Plugins",
		itemOpenPlugins: "Open Plugins",
		// Its tools kind's title in Settings (`switchesPage`).
		toolsTitle: "Plugin tools",
		// Its tools kind's Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote:
			"Agents load changed plugins, restart the server, turn plugins on and off, and install, update or create them: they change what runs on this Pi.",
		toolsHidden: "Disabled here: agents here and below get no plugin tools.",
		toolApply: "Apply plugin changes",
		toolApplyLine: "Loads changed plugins on the server and in every session.",
		toolRestart: "Restart the server",
		toolRestartLine: "Every session's work pauses for a moment.",
		toolConfig: "Read the config files",
		toolErrors: "Read page errors",
		toolErrorsLine: "What people's pages hit, with who sent it.",
		toolList: "List plugins",
		toolSwitch: "Turn plugins on and off",
		toolSources: "List plugin sources",
		toolCheckUpdates: "Check for updates",
		toolInstall: "Install plugins",
		toolInstallLine: "Their server code runs with access to all of Pi.",
		toolRemove: "Remove plugin sources",
		toolRemoveLine: "Their plugins stop; their data stays.",
		toolUpdate: "Update plugins",
		toolRetry: "Retry a failed install",
		toolNew: "Create a plugin",
		toolNewLine: "In a new folder on the server's machine.",
	},
});
