// The computer's git, which git sources run: whether it is there, and what a person without it reads. Pi Roam brings
// none.

import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { CommandFailed, METADATA_MS, runCommand } from "./commands.ts";

/**
 * Where macOS has a stand-in for git: without Apple's developer tools, running it opens a window offering them, on the
 * computer Pi runs on, also when nobody there asked (an update check, a person far away).
 */
const APPLE_GIT = "/usr/bin/git";

/**
 * Whether `git` runs on this computer (`git --version`, under the metadata deadline). Apple's stand-in is run only
 * where `xcode-select -p` finds the developer tools; a git found before it on `PATH` (Homebrew's) runs as it is.
 * Rejects with the context's reason when that aborts.
 */
export async function gitInstalled(context: Context): Promise<boolean> {
	if (
		process.platform === "darwin" &&
		(await gitOnPath()) === APPLE_GIT &&
		!(await runs("xcode-select", "-p", context))
	)
		return false;
	return runs("git", "--version", context);
}

/** The `git` a command finds: the first executable of that name on `PATH`. */
async function gitOnPath(): Promise<string | undefined> {
	for (const folder of (process.env.PATH ?? "").split(delimiter)) {
		const path = join(folder, "git");
		const found = await access(path, constants.X_OK).then(
			() => true,
			() => false,
		);
		if (folder !== "" && found) return path;
	}
	return undefined;
}

/** Whether `command` with `arg`, which only tells something, starts and succeeds. */
export async function runs(command: string, arg: string, context: Context): Promise<boolean> {
	try {
		const bounds = { cwd: dirname(process.execPath), timeoutMs: METADATA_MS, maxBytes: 64 * 1024 };
		await runCommand(command, [arg], `${command} ${arg}`, bounds, context);
		return true;
	} catch (error) {
		if (!(error instanceof CommandFailed)) throw error;
		return false;
	}
}

/** What needed git: a source, or something npm installs for one. */
export type NeededBy = "a plugin" | "a dependency";

/**
 * What a person without git reads: what needs it, and how to install it on `platform`, the system of the computer Pi
 * runs on, with git's own page for it. A terminal shows the address as it is; the Plugins page makes a link of it
 * (`plugins/chrome/problem-text.tsx`).
 */
export function noGit(platform: NodeJS.Platform, by: NeededBy = "a plugin"): string {
	const first = `${by} from a git repository needs git, which isn't installed on the computer Pi runs on. Install git first`;
	switch (platform) {
		case "darwin":
			return `${first}: run "xcode-select --install" in Terminal (${GIT_PAGES}mac has other ways), then try again`;
		case "win32":
			// A running process keeps the PATH it started with; a restart without this Pi's own flags is another Pi's.
			return (
				`${first}: get it from ${GIT_PAGES}windows and restart this Pi from a new terminal (pi-roam restart, with ` +
				"the same --pi or --dir as before, if any), then try again"
			);
		default:
			return `${first} (${GIT_PAGES}linux has the command for your system), then try again`;
	}
}

/** Git's own install pages, one a system. */
const GIT_PAGES = "https://git-scm.com/install/";
