// The control plugin's texts: what a refused agent reads, and its tools' cards in a transcript.

import { controlPlugin } from "./plugin.ts";

/** The control plugin's texts, by key. */
export const messages = controlPlugin.messages({
	en: {
		noWork: "Applying, restarting and switching plugins need Work on This device for this session's agents.",
		notStartable: (problems: string) =>
			`Not restarted: the server would not start on the checkout as it is, so it keeps running.\n${problems}`,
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
	},
});
