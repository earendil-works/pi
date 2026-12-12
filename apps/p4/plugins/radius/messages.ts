// The Radius plugin's texts people see: the sign-in's, the Radius machine's and the model provider's titles and ticks,
// the Radius thing's Settings (the sign-in, the owner's machines and adding one, the models' and tools' switches, the
// registration with Radius and its link), its MCP server's sign-in source, the sign-in through Radius's page, a Radius
// machine's Settings, what a failed sign-in, refresh, request, connection or model request says, and why a machine
// can't forward a port. Imported by the contract and by every facet that renders.

import { radiusPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = radiusPlugin.messages({
	en: {
		plugin: "Radius",
		accountTitle: "Radius",
		radiusMachine: "Radius machine",
		modelProviderTitle: "Radius (this Pi's account)",
		modelProviderConnected: "Signed in · through this Pi's Radius account",
		modelProviderNotConnected: "Not signed in: sign in to Radius first",
		modelProviderModels: "Models",
		modelProviderSearch: "Search models",
		modelProviderNoneFound: "No model matches.",
		modelProviderOpenSignIn: "Open this Pi's Radius account",
		tickManage: "Manage",
		tickEdit: "Edit",
		signedOut:
			"This Pi isn't signed in to Radius. Sign in once: Radius machines, Radius models and remote access use this account and bill your organization.",
		signIn: "Sign in to Radius",
		code: "Code",
		approveAt: "Approve it at",
		openRadius: "Open Radius",
		codeHint: (when: string) =>
			`Enter the code at Radius to sign this Pi in. It is valid until ${when}; this page goes on once you approve it.`,
		ownerSigningIn: "An owner is signing this Pi in to Radius.",
		cancel: "Cancel",
		signInHeading: "Account",
		signedInAs: "Signed in as",
		userIn: (user: string, organization: string) => `${user} in ${organization}`,
		gateway: "Radius",
		signInAgainLine: "Radius no longer lets this Pi in: sign in again.",
		signInAgain: "Sign in again",
		signOut: "Sign out of Radius",
		signOutTitle: "Sign this Pi out of Radius?",
		signOutHint:
			"Radius machines disconnect and Radius models stop answering until this Pi signs in again. The things in Pi stay.",
		signOutConfirm: "Sign out",
		details: "Details",
		copied: "Copied",
		copyCode: "Copy the code",
		copy: "Copy",
		copyCommand: "Copy the command",
		ownerOnly: "Only an owner may sign this Pi in to Radius: the Radius account is the owner's.",
		ownerOnlyMachines:
			"Only an owner may change which Radius machines are in Pi: they connect with the owner's Radius account.",
		ownerOnlyModels: "Only an owner may change whether Radius models are in Pi: they bill the owner's organization.",
		ownerOnlyProvider: "Only an owner may add the Radius model provider: it uses the owner's Radius account.",
		notSignedIn: "This Pi isn't signed in to Radius: an owner signs it in from Radius, in Pi's things.",
		signInRefused: "Radius no longer lets this Pi in: an owner signs it in again from Radius, in Pi's things.",
		denied: "Signing in was declined at Radius.",
		expired: "The code ran out before it was approved: sign in again.",
		unreachable: "Radius can't be reached from this machine: check the network.",
		radiusFailed: "Radius couldn't do this now: the details say what it answered.",
		noSignInAgain:
			"This model provider uses this Pi's Radius account: an owner signs in from Radius, in Pi's things.",
		machines: "Your machines at Radius",
		syncSwitch: "Add my Radius machines to Pi",
		syncHint:
			"Each machine shows in Pi by itself and goes when it leaves Radius. One you delete in Pi stays out until you add it back here.",
		models: "Radius models",
		modelsSwitch: "Add Radius models to Pi",
		modelsHint:
			"A Radius model provider shows in Pi while this Pi is signed in. Deleting it in Pi turns this off; turning it off deletes it.",
		tools: "Radius tools",
		toolsSwitch: "Add Radius tools to Pi",
		toolsHint:
			"An MCP server named radius shows in Pi while this Pi is signed in, so agents can use Radius's tools with this account. Deleting it in Pi turns this off; turning it off deletes it.",
		ownerOnlyTools:
			"Only an owner may change whether Radius tools are in Pi: they act with the owner's Radius account.",
		mcpSource: "this Pi's Radius account",
		mcpSignedOut: "This Pi isn't signed in to Radius: sign in on the Radius thing in Pi.",
		noMachines: "No machines at Radius yet: add one above.",
		listing: "Asking Radius for your machines…",
		online: "Online",
		offline: "Offline",
		unknown: "Unknown",
		lastSeen: (when: string) => `Last seen ${when}`,
		inPi: "In Pi",
		deletedByHand: "Deleted in Pi",
		notInPi: "Not in Pi yet",
		addBack: "Add it back",
		addToPi: "Add to Pi",
		addMachine: "Add a machine",
		addHint:
			"Run one of these commands on the machine you want to add. It installs the Radius agent (pi-env), which connects the machine to Radius. It then shows in your machines here, and in Pi by itself while the switch is on.",
		asking: "Asking Radius for a code…",
		expires: (when: string) => `The code works once, until ${when}.`,
		shell: "macOS and Linux",
		powershell: "Windows (PowerShell)",
		newCode: "New code",
		machine: "Machine",
		machineId: "Radius ID",
		atRadius: "At Radius",
		gone: "Not listed at Radius any more",
		ready: "Ready",
		unavailable: "Unavailable",
		remove: "Remove from Radius",
		removeTitle: "Remove this machine from Radius?",
		removeHint:
			"Radius forgets the machine and disconnects its agent: no Pi reaches it until it is added again. With the switch on, it goes from Pi too.",
		removeConfirm: "Remove",
		removed: "Removed from Radius.",
		notListed: "This machine isn't one of yours at Radius now.",
		notAgent: "Only a session's agent working on this machine may connect to it.",
		staleTarget: "This connection to the machine is no longer valid: ask for the machine again.",
		machineOffline:
			"The machine isn't connected to Radius: it is off or asleep, or its pi-env agent isn't running. Start it, then try again.",
		machineRemoved: "The machine was removed from Radius: enroll it again, or delete this thing.",
		connectFailed: "Couldn't connect to the machine through Radius: the details say what went wrong.",
		remote: "Remote access",
		remoteSwitch: "Register this Pi with Radius",
		remoteHint:
			"This Pi shows in your Pis at Radius, and you open it there from anywhere, signed in as you. Only you: nobody else gets in through Radius.",
		remoteStatus: "Link",
		remoteOff: "Off",
		remoteConnecting: "Connecting…",
		remoteConnected: "Connected",
		remoteRetrying: "Retrying",
		remoteOpen: "Open at Radius",
		ownerOnlyRemote: "Only an owner may register this Pi with Radius: it opens the Pi to the owner's Radius account.",
		remoteFailed: "Radius refused this Pi's link: the details say what it answered.",
		remoteNotEnabled:
			"Radius hasn't enabled Pis for this account yet. Ask your Radius administrator; this Pi tries again meanwhile.",
		remoteTaken:
			"Another Pi with this registration is connected to Radius (a copy of this Pi's data?). This Pi connects once it leaves.",
		remoteRateLimited: "This Pi connected to Radius too often. It tries again in a minute.",
		remoteLost: "The link to Radius was lost. This Pi connects again.",
		remoteSignIn: "Radius",
		remoteSigningIn: "Signing in…",
		remoteSignInFailed: "Radius couldn't sign you in to this Pi. Reload to try again.",
		// This device's port forwards, carried on the link.
		forwardsSignedOut:
			"This Pi isn't signed in to Radius: an owner signs it in on the Radius thing's Settings, in Global, to forward ports.",
		forwardsRemoteOff:
			"Remote access is off: an owner turns on Register this Pi with Radius under Remote access, in the Radius thing's Settings, to forward this device's ports.",
		noForward: "This port forward is gone.",
		tooManyForwards: (count: number) => `This device has ${count} port forwards already: close one first.`,
		ownPort: (port: number) => `Port ${port} is this Pi's own: it is never forwarded.`,
		forwardsFailed: "Couldn't reach the machine's port forwards: the details say what went wrong.",
		machineNoForwards: "This machine's Radius agent (pi-env) is too old to forward ports: update it on the machine.",
	},
});
