// The public address plugin's texts people read: its kind's title and ticks, its Settings part, its refusals.

import { publicAddressPlugin } from "./plugin.ts";

/** The public address plugin's texts, by key. */
export const messages = publicAddressPlugin.messages({
	en: {
		kindTitle: "Public address",
		tickRead: "Read",
		tickEdit: "Edit",
		help: "The host names this Pi answers on besides localhost, such as the one a reverse proxy or tunnel forwards to it.",
		hosts: "Host names",
		none: "None yet.",
		add: "Add",
		current: "This page",
		change: (host: string) => `Change ${host}`,
		remove: (host: string) => `Remove ${host}`,
		removeTitle: (host: string) => `Remove ${host}?`,
		removeText: "This Pi then refuses requests for this host name.",
		removeHere:
			"This page uses this host name, so it stops working once the name is removed. To keep working, open this Pi on localhost or at another host name.",
		removeAct: "Remove",
		editTitle: "Change host name",
		editText: "This Pi then refuses requests for the old name.",
		editHere:
			"This page uses this host name, so it stops working once the name changes. To keep working, open this Pi at the new name.",
		hostName: "Host name",
		save: "Save",
		cancel: "Cancel",
		others: (hosts: string) => `Other plugins allow: ${hosts}.`,
		onlyLocal: "Requests for other host names are refused; localhost always works.",
		notHost:
			"Enter a host name of letters, digits, dots and dashes, with an optional port after a colon (example.com:8443).",
		already: "This host name is already in the list.",
		tooMany: "You can add at most 32 host names. Remove one first.",
		signInElsewhere: "Other devices",
		offerHost: "To reach this Pi from other devices, add the host name a reverse proxy or tunnel forwards to it.",
		offerOpen: "Add a host name",
	},
});
