// The file vault's key on disk as the secrets plugin lays it out (`plugins/secrets/file-vault.ts`, whose tests hold the
// two together): its path, and a gate on its next read (`fs.promises.open` of the key file, mocked for the case: the
// file vault opens it to load the key), for a built-in plugin's test that makes a credential unreadable or pauses a
// read between its row and its key.

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, dirname, join } from "node:path";
import type { TestContext } from "node:test";

/** The path of file vault `vault`'s key beside data directory `dataDir` (and outside its backups). */
export function fileVaultKeyPath(dataDir: string, vault: string): string {
	const scope = createHash("sha256").update(vault).digest("hex");
	return join(dirname(dataDir), `.${basename(dataDir)}.secrets-key-${scope}`, "key");
}

/**
 * Gates the next read of a file vault's key during case `t`: `around` runs once that read is asked (`before`, the key
 * not read yet) and the read goes on once `around` resolves; reads after it pass.
 */
export function gateKeyRead(t: TestContext, around: () => Promise<void>): void {
	const open = fs.open;
	// Synced to the named exports too (`import { open } from "node:fs/promises"`, the plugin's module), and back.
	const restore = () => {
		gate.mock.restore();
		syncBuiltinESMExports();
	};
	const gate = t.mock.method(fs, "open", async (...args: Parameters<typeof open>) => {
		if (!String(args[0]).includes(".secrets-key-")) return open(...args);
		restore();
		await around();
		return open(...args);
	});
	syncBuiltinESMExports();
	t.after(restore);
}
