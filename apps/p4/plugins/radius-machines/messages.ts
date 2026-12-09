// The radius-machines plugin's texts people see: the Radius machine's title and Edit tick, its Make form (the owner's
// machines, adding one with its install commands) and Settings, and what a failed connection or a refusal says. Imported
// by the contract and by every facet that renders.

import { radiusMachinesPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = radiusMachinesPlugin.messages({
	en: {
		radiusMachine: "Radius machine",
		tickEdit: "Edit",
		machines: "Your machines at Radius",
		noMachines: "No machines yet: add one below.",
		online: "Online",
		offline: "Offline",
		unknown: "Unknown",
		lastSeen: (when: string) => `Last seen ${when}`,
		pick: "Use this machine",
		pickFirst: "Choose a machine.",
		picked: "Chosen",
		addMachine: "Add a machine",
		addHint:
			"Run one of these commands on the machine. It installs pi-env's agent, which connects the machine to your Radius; the machine then shows in the list above.",
		code: "Enrollment code",
		expires: (when: string) => `Valid until ${when}, once.`,
		shell: "macOS and Linux",
		powershell: "Windows (PowerShell)",
		copied: "Copied",
		newCode: "New code",
		machine: "Machine",
		machineId: "Radius ID",
		atRadius: "At Radius",
		gone: "Not listed at Radius any more",
		status: "Status",
		ready: "Ready",
		unavailable: "Unavailable",
		details: "Details",
		remove: "Remove from Radius",
		removeHint:
			"Radius forgets the machine and disconnects its agent: no Pi reaches it until it is enrolled again. This thing stays.",
		removeConfirm: "Remove",
		cancel: "Cancel",
		removed: "Removed from Radius.",
		ownerOnly: "Only an owner may add Radius machines: they connect with the owner's Radius sign-in.",
		notListed: "This machine isn't one of yours at Radius: pick one from the list.",
		notAgent: "Only a session's agent working on this machine may connect to it.",
		staleTarget: "This connection to the machine is no longer valid: ask for the machine again.",
		signedOut: "This Pi isn't signed in to Radius: sign in to Radius first.",
		radiusRefusedSignIn: "Radius didn't accept this Pi's sign-in: sign in to Radius again.",
		machineOffline:
			"The machine isn't connected to Radius: it is off or asleep, or its pi-env agent isn't running. Start it, then try again.",
		machineRemoved: "The machine was removed from Radius: enroll it again, or delete this thing.",
		unreachable: "Radius can't be reached from this machine: check the network.",
		connectFailed: "Couldn't connect to the machine through Radius: the details say what went wrong.",
		radiusFailed: "Radius couldn't do this now: the details say what it answered.",
	},
});
