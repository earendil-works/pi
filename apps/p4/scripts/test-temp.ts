// The test and mutation runners' temporary folders. esbuild lists every ancestor folder of a file it bundles in
// full, once per build: under a crowded system temporary folder a server spent a second or more per plugin doing so.

import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const A_DAY_MS = 24 * 60 * 60 * 1000;

/** Gives this runner and its children a temporary folder of their own until exit; cleans up old runs killed hard. */
export function setTestTemp(): string {
	const root = join(userCacheFolder(), "p4-tests");
	mkdirSync(root, { recursive: true });
	for (const entry of readdirSync(root)) {
		if (!entry.startsWith("run-")) continue;
		const path = join(root, entry);
		// Another run can end between the listing and the stat.
		const info = statSync(path, { throwIfNoEntry: false });
		if (info && Date.now() - info.mtimeMs > A_DAY_MS) rmSync(path, { recursive: true, force: true });
	}
	const folder = mkdtempSync(join(root, "run-"));
	process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
	for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = folder;
	return folder;
}

/** The user's cache folder: %LOCALAPPDATA% on Windows, ~/Library/Caches on macOS, $XDG_CACHE_HOME or ~/.cache elsewhere. */
function userCacheFolder(): string {
	if (process.platform === "win32") return process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
	if (process.platform === "darwin") return join(homedir(), "Library", "Caches");
	return process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
}
