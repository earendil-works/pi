// The ports plugin's texts people read, imported by the contract and by every facet that renders.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { portsPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = portsPlugin.messages({
	en: {
		kindTitle: "Port forward tools",
		// What disabling the tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no port forward tools.",
		tickRead: "See which tools are on",
		tickUse: "Forward ports",
		// Version 1's tick alone (`PortsKindV1`): no thing of today's gives it.
		tickManage: "Open and close port forwards",
		tickEdit: "Switch the port forward tools on and off",
		// The agents' tools' switches (Settings and the make form): the note above them, a row per tool.
		toolsNote:
			"Agents can give a program on their machine, such as a website they are building, its own link. An owner sees and closes these links in the machine's Settings.",
		toolList: "List forwards",
		toolOpen: "Open forwards",
		toolOpenLine: "Agents can make a port public to anyone with the link.",
		toolClose: "Close forwards",
		// The forwards in a machine's Settings, under their heading.
		forwards: "Port forwards",
		settingsNote: "Give a local service, such as a development server, its own link.",
		sessionNote: "Only ports forwarded by this session's agents are shown.",
		signedOut: "An owner needs to sign this Pi in to Radius to forward ports.",
		remoteOff: "Remote access is off. An owner can turn it on to forward ports.",
		details: "Details",
		copyDetails: "Copy details",
		detailsOf: (name: string) => `Details for ${name}`,
		closeHint: "Closing the forward stops access through its links.",
		badName: (max: number) => `Use at most ${max} characters.`,
		noForwards: "No ports forwarded.",
		forwardPort: "Forward a port",
		port: "Port",
		name: "Name",
		namePlaceholder: "Optional",
		portOf: (port: number) => `Port ${port}`,
		/** A named forward's port when its link is public: one text, so each language agrees "Public" with "Port". */
		portPublic: (port: number) => `Port ${port} · Public`,
		publicLabel: "Anyone with the link",
		openPublicHint: "Leave unchecked to limit access to the signed-in owner",
		publicHint: "When off, only the signed-in owner can open this link.",
		// How a forward was opened: by a person (their name, or `openedBySomeone` where the reader can't see it), by a
		// session's agents (its name, or `aSession`).
		openedByPerson: (person: string) => `Opened by ${person}`,
		openedBySomeone: "Opened by someone",
		openedByAgents: (session: string) => `Opened by the agents of ${session}`,
		openedElsewhere: "Not opened by this Pi",
		aSession: "a session",
		publicShort: "Public",
		address: "Address",
		publicAddress: "Public address",
		noAddress: "Not known yet",
		open: "Open",
		openInNewTab: "Open in new tab",
		copyLink: "Copy link",
		copyPublicLink: "Copy public link",
		copied: "Copied",
		copyFailed: "Couldn't copy. Try again or copy manually.",
		closeForward: "Close the forward",
		forward: "Forward",
		badPort: "A port is a number from 1 to 65535.",
		// The agents' tools' cards: a call's line while it runs and after, with the port it names (a number); a call
		// whose arguments name none has words of its own.
		cardForwarding: (port: string) => `Forwarding port ${port}`,
		cardForwarded: (port: string) => `Forwarded port ${port}`,
		cardForwardingNothing: "Forwarding a port",
		cardForwardedNothing: "Forwarded a port",
		itemForwarded: (address: string) => `Forwarded · ${address}`,
		cardListing: "Listing forwards",
		cardListed: "Listed forwards",
		cardClosing: (port: string) => `Closing port ${port}`,
		cardClosed: (port: string) => `Closed port ${port}`,
		cardClosingNothing: "Closing a forward",
		cardClosedNothing: "Closed a forward",
		// The open tool's part of a run's summary, first or later among its parts.
		cardRuns: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Forwarded" : "forwarded"} ${count === 1 ? "a port" : `${formatNumber(count)} ports`}`,
		// An open's forward once it is gone.
		forwardClosed: "Closed",
		// Refusals.
		noCarrier: "This machine can't forward ports.",
		ownerOnly: "Only an owner opens, changes and closes port forwards: they go out under the owner's account.",
		notLetIn: "You may not see the port forwards of this machine here.",
		noMachine: "This conversation works on no machine, so it has no ports to forward.",
	},
});
