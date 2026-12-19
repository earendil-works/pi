// The ports plugin's texts people read, imported by the contract and by every facet that renders.

import { portsPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = portsPlugin.messages({
	en: {
		kindTitle: "Port forwards",
		// What hiding port forwards from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine:
			"Disabled here: nobody here and below sees port forwards, and agents here and below get no port forward tools.",
		tickRead: "See port forwards and which tools are on",
		tickUse: "Forward ports",
		tickManage: "Open and close port forwards",
		tickEdit: "Switch the port forward tools on and off",
		// The agents' tools' switches (Settings, under their heading, and the make form): the note above them, a row per
		// tool.
		toolsHeading: "Agent tools",
		toolsNote:
			"Agents give a dev server on the machine they work on an address of its own: they open, list and close port forwards.",
		toolList: "List forwards",
		toolOpen: "Open forwards",
		toolOpenLine: "Gives a port of the session's machine an address.",
		toolClose: "Close forwards",
		// The Settings part.
		settingsNote: "Programs listening on a port of a machine, reached at an address of their own.",
		sessionNote: "The ports this session's agents forwarded.",
		noForwards: "No ports forwarded.",
		forwardPort: "Forward a port",
		port: "Port",
		name: "Name",
		namePlaceholder: "Optional",
		portOf: (port: number) => `Port ${port}`,
		publicLabel: "Anyone with the link",
		openPublicHint: "Leave unchecked to limit access to the signed-in owner",
		publicHint: "Anyone may open it without signing in. Off: only the owner, signed in.",
		openedByPerson: "Opened by",
		openedByAgents: "Opened by the agents of",
		openedElsewhere: "Not opened by this Pi",
		aSession: "a session",
		aPerson: "someone",
		publicShort: "Public",
		address: "Address",
		publicAddress: "Public address",
		noAddress: "Not known yet",
		open: "Open",
		openInNewTab: "Open in new tab",
		copyLink: "Copy link",
		copyPublicLink: "Copy public link",
		copied: "Copied",
		copyFailed: "Could not copy. Try again or copy manually.",
		closeForward: "Close the forward",
		forward: "Forward",
		badPort: "A port is a number from 1 to 65535.",
		// The agents' tools' cards: a call's verb while it runs and after.
		cardForwarding: "Forwarding",
		cardForwarded: "Forwarded",
		itemForwarded: (address: string) => `Forwarded · ${address}`,
		cardListing: "Listing",
		cardListed: "Listed",
		cardClosing: "Closing",
		cardClosed: "Closed",
		cardRuns: (count: number) => (count === 1 ? "Forwarded a port" : `Forwarded ${count} ports`),
		// An open's forward once it is gone.
		forwardClosed: "Closed",
		// Refusals.
		noCarrier: "This machine can't forward ports.",
		ownerOnly: "Only an owner opens, changes and closes port forwards: they go out under the owner's account.",
		notLetIn: "You may not see the port forwards of this machine here.",
		noMachine: "This conversation works on no machine, so it has no ports to forward.",
	},
});
