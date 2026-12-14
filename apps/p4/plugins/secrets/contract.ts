// The secrets plugin's contract (`@earendil-works/p4/v1/secrets`): the vault interface and Pi's built-in file-vault
// kind.

import { obj } from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** Implemented by each vault kind; Secrets stores its encrypted values separately. */
export const VaultV1 = secretsPlugin.interface("vault", {
	version: 1,
	ticks: {},
});

/** File-backed custodians; Pi seeds its built-in key vault. */
export const FileVaultKind = secretsPlugin.thing("file", {
	implements: VaultV1,
	version: 1,
	seed: { name: "Built-in key vault", input: {} },
	input: obj({}),
	ticks: {},
});
