// The control plugin's texts: what a refused agent reads, and its tools' cards in a transcript.

import { formatNumber } from "@earendil-works/pi-roam/v1";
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
		cardApplies: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Applied" : "applied"} plugin changes${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardRestarting: "Restarting the server",
		cardRestarted: "Restarted the server",
		cardRestartFailed: "Restart failed",
		cardRestarts: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Restarted" : "restarted"} the server${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardConfigReading: "Reading the configuration",
		cardConfigRead: "Read the configuration",
		cardConfigFailed: "Reading the configuration failed",
		cardConfigReads: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Read" : "read"} the configuration${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardListing: "Listing the plugins",
		cardListed: "Listed the plugins",
		cardListFailed: "Listing the plugins failed",
		cardLists: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Listed" : "listed"} the plugins${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardErrorsReading: "Reading the page errors",
		cardErrorsRead: "Read the page errors",
		cardErrorsFailed: "Reading the page errors failed",
		cardErrorsReads: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Read" : "read"} the page errors${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardTurningOn: (plugin: string) => `Turning on ${plugin}`,
		cardTurningOnMany: (count: number) => `Turning on ${formatNumber(count)} plugins`,
		cardTurningOff: (plugin: string) => `Turning off ${plugin}`,
		cardTurningOffMany: (count: number) => `Turning off ${formatNumber(count)} plugins`,
		cardTurnedOn: (plugin: string) => `Turned on ${plugin}`,
		cardTurnedOnMany: (count: number) => `Turned on ${formatNumber(count)} plugins`,
		cardTurnedOff: (plugin: string) => `Turned off ${plugin}`,
		cardTurnedOffMany: (count: number) => `Turned off ${formatNumber(count)} plugins`,
		cardSwitching: "Switching plugins",
		cardSwitched: "Switched plugins",
		cardSwitchFailed: "Switch failed",
		cardSwitches: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Switched" : "switched"} plugins${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardSourcesReading: "Reading the plugin sources",
		cardSourcesRead: "Read the plugin sources",
		cardSourcesFailed: "Reading the plugin sources failed",
		cardSourcesReads: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Read" : "read"} the plugin sources${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardChecking: "Checking for plugin updates",
		cardChecked: "Checked for plugin updates",
		cardCheckFailed: "Checking for plugin updates failed",
		cardChecks: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Checked" : "checked"} for plugin updates${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardInstalling: "Installing a plugin",
		cardInstalled: "Installed a plugin",
		cardInstallFailed: "Install failed",
		cardInstalls: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Installed" : "installed"} a plugin`
				: `${place === "first" ? "Installed" : "installed"} plugins ${formatNumber(count)} times`,
		cardRemoving: "Removing a plugin source",
		cardRemoved: "Removed a plugin source",
		cardRemoveFailed: "Removal failed",
		cardRemovals: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Removed" : "removed"} a plugin source`
				: `${place === "first" ? "Removed" : "removed"} plugin sources ${formatNumber(count)} times`,
		cardUpdating: "Updating plugins",
		cardUpdated: "Updated plugins",
		cardUpdateFailed: "Update failed",
		cardUpdates: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Updated" : "updated"} plugins${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		cardRetrying: "Retrying a plugin source",
		cardRetried: "Retried a plugin source",
		cardRetryFailed: "Retry failed",
		cardRetries: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Retried" : "retried"} a plugin source`
				: `${place === "first" ? "Retried" : "retried"} plugin sources ${formatNumber(count)} times`,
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
		cardMakes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Made" : "made"} ${count === 1 ? "a new plugin" : `${formatNumber(count)} new plugins`}`,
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
		toolsNote: "Agents can change what runs on this Pi. These tools require Work access on This device.",
		toolsHidden: "Disabled here: agents here and below get no plugin tools.",
		groupRuntime: "Server and diagnostics",
		groupPlugins: "Installed plugins",
		groupSources: "Sources and updates",
		toolApply: "Apply plugin changes",
		toolApplyLine: "Loads changed plugins on the server and in every session.",
		toolRestart: "Restart the server",
		toolRestartLine: "Briefly pauses work in every session.",
		toolConfig: "Read configuration",
		toolErrors: "Read page errors",
		toolErrorsLine: "Includes who reported each error.",
		toolList: "List plugins",
		toolSwitch: "Turn plugins on and off",
		toolSources: "List plugin sources",
		toolCheckUpdates: "Check for updates",
		toolInstall: "Install plugins",
		toolInstallLine: "Their server code runs with access to all of Pi.",
		toolRemove: "Remove plugin sources",
		toolRemoveLine: "Stops the plugins but keeps their data.",
		toolUpdate: "Update plugins",
		toolRetry: "Retry a failed install",
		toolNew: "Create a plugin",
		toolNewLine: "In a new folder on the server's machine.",
	},
});
