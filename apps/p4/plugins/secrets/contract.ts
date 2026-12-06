// The vault interface and Pi's built-in file-vault kind.

import { obj } from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";

/** Identifies Pi's built-in key-custodian role; Secrets stores values separately and exposes no MVP extension point. */
export const VaultV1 = secretsPlugin.interface("vault", {
	version: 1,
	ticks: {},
});

/** Pi's file-backed key custodian, maintained as the secrets plugin's one thing. */
export const FileVaultKind = secretsPlugin.thing("file", {
	implements: VaultV1,
	version: 1,
	makers: "plugin",
	seed: { name: "Local key vault", input: {} },
	input: obj({}),
	ticks: {},
});
