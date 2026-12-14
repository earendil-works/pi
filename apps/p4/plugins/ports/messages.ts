// The ports plugin's texts people read: the kind's title and ticks, its Settings part (each machine's forwards, how
// each was opened, its addresses, forwarding a port), the agents' tools' cards, and the refusals. Imported by the
// contract and by every facet that renders.

import { portsPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = portsPlugin.messages({
	en: {
		plugin: "Port forwards",
		kindTitle: "Port forwards",
		// What hiding port forwards from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: nobody here and below sees port forwards, and agents here can't forward ports.",
		tickRead: "See port forwards",
		tickUse: "Forward ports",
		tickManage: "Open and close port forwards",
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
		copyLink: "Copy link",
		copyPublicLink: "Copy public link",
		copied: "Copied",
		closeForward: "Close the forward",
		forward: "Forward",
		badPort: "A port is a number from 1 to 65535.",
		// The agents' tools' cards: a call's verb while it runs and after.
		cardForwarding: "Forwarding",
		cardForwarded: "Forwarded",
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
