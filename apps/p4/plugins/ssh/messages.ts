// The ssh plugin's texts people see: the SSH host's title and Edit tick, its Make and Settings forms, the host-key
// trust step, and the refusals a person can cause. Imported by the contract and by every facet that renders.

import { sshPlugin } from "./plugin.ts";

/** The ssh plugin's texts, by key. */
export const messages = sshPlugin.messages({
	en: {
		sshHost: "SSH host",
		tickEdit: "Edit",
		host: "Host",
		hostHint: "A host name, an address or an alias of ~/.ssh/config on this machine.",
		user: "User",
		port: "Port",
		key: "Key",
		keyManaged: "A key Pi makes",
		keySystem: "This machine's SSH setup",
		identityFile: "Identity file",
		identityFileHint: "A private key file on this machine; empty: ssh's own defaults, agent and ~/.ssh/config.",
		publicKey: "Public key",
		publicKeyHint: "Add this line to ~/.ssh/authorized_keys on the host.",
		copied: "Copied",
		publicKeyLater: "Pi makes the key with the host; its public key shows here then.",
		scan: "Check the host key",
		scanning: "Checking…",
		fingerprints: "Compare these fingerprints with the host's own before you trust them:",
		trust: "Trust this key",
		trustFirst: "Trust the host first.",
		save: "Save",
		scanAgain: "The host changed: check its host key and trust it before saving.",
		noMake: "You may not add SSH hosts here.",
		systemOwnerOnly: "Only an owner may use this machine's SSH setup; choose a key Pi makes.",
		notAgent: "Only a session's agent working on this machine may connect to it.",
		noHostKey: "No host key came from this host.",
	},
});
