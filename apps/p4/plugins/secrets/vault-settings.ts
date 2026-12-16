// The owner-only page contract for vault metadata and explicit changes to key storage.

import {
	arr,
	bool,
	KindName,
	lit,
	method,
	nul,
	obj,
	Server,
	type Static,
	str,
	ThingId,
	union,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";

export const VaultPosition = union([
	obj({ kind: lit("idle"), primary: ThingId }),
	obj({ kind: lit("preparing"), primary: ThingId, target: ThingId }),
	obj({ kind: lit("transferring"), primary: ThingId, source: ThingId }),
]);
export type VaultPosition = Static<typeof VaultPosition>;

const VaultAction = union([
	obj({ kind: lit("start"), destination: KindName }),
	obj({ kind: lit("resume") }),
	obj({ kind: lit("cancel") }),
]);
export type VaultAction = Static<typeof VaultAction>;

const VaultOption = obj({ kind: KindName, label: str(), selectable: bool() });
export type VaultOption = Static<typeof VaultOption>;

const VaultChange = obj({ destination: KindName, rotated: bool(), recoveryKey: union([str(), nul()]) });
export type VaultChange = Static<typeof VaultChange>;

/** Recovery text is returned only to the caller that completes a file-vault migration. */
export const VaultSettings = secretsPlugin.remote("vault-settings", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		backends: arr(VaultOption),
		status: whileFollowed(union([obj({ at: VaultPosition, primaryKind: KindName }), nul()])),
	},
	methods: {
		inventory: method(obj({}), arr(ThingId)),
		change: method(obj({ at: VaultPosition, action: VaultAction }), union([VaultChange, nul()])),
	},
});
