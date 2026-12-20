// The public address plugin's texts people read: its kind's title and ticks, its Settings part, its refusals.

import { publicAddressPlugin } from "./plugin.ts";

/** The public address plugin's texts, by key. */
export const messages = publicAddressPlugin.messages({
	en: {
		kindTitle: "Public address",
		tickRead: "Read",
		tickEdit: "Edit",
		help: "The host names this Pi answers on besides localhost: the one a reverse proxy or tunnel forwards to it.",
		hosts: "Host names",
		none: "None yet.",
		add: "Add",
		current: "This page",
		change: (host: string) => `Change ${host}`,
		remove: (host: string) => `Remove ${host}`,
		removeTitle: (host: string) => `Remove ${host}?`,
		removeText: "Requests for it are refused from then on.",
		removeHere:
			"This page uses it: the page stops working as soon as it is removed. Open the Pi on localhost or another host name to go on.",
		removeAct: "Remove",
		editTitle: "Change host name",
		editText: "Requests for the old name are refused from then on.",
		editHere: "This page uses it: the page stops working once it changes. Open the Pi at the new name to go on.",
		hostName: "Host name",
		save: "Save",
		cancel: "Cancel",
		others: (hosts: string) => `Other plugins allow: ${hosts}.`,
		onlyLocal: "Requests for other host names are refused; localhost always works.",
		notHost: "Not a host name: letters, digits, dots and dashes, and a port after a colon (example.com:8443).",
		already: "Already in the list.",
		tooMany: "At most 32 host names.",
		signInElsewhere: "Sign in from another device",
		offerHost:
			"Other devices reach this Pi at a host name a reverse proxy or tunnel forwards to it, once it is added here.",
		offerOpen: "Add a host name",
	},
});
