// The Chromium a page test runs in: the one `CHROMIUM_BIN` names, else the machine's own, newest first of what is there: a
// Chrome or Chromium on the `PATH` (GitHub's Ubuntu runners have `google-chrome`), an app's in its usual place, one that
// Playwright downloaded.

import { accessSync, constants, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/** The names a Chrome or Chromium has on the `PATH`. */
const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"];

/** Where Playwright keeps the browsers it downloads, by platform, and a browser's binary in one's folder. */
const PLAYWRIGHT: Readonly<Record<string, readonly [cache: string, binary: string]>> = {
	linux: [".cache/ms-playwright", "chrome-linux64/chrome"],
	darwin: ["Library/Caches/ms-playwright", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"],
	win32: ["AppData/Local/ms-playwright", "chrome-win/chrome.exe"],
};

/** The machine's Chromium, or `undefined` where it has none (`NO_CHROMIUM` says what to do). */
export function chromiumPath(
	env: NodeJS.ProcessEnv = process.env,
	platform: NodeJS.Platform = process.platform,
	home = homedir(),
): string | undefined {
	if (env.CHROMIUM_BIN !== undefined && env.CHROMIUM_BIN !== "") return env.CHROMIUM_BIN;
	const suffix = platform === "win32" ? ".exe" : "";
	const onPath = (env.PATH ?? "")
		.split(delimiter)
		.flatMap((folder) => (folder === "" ? [] : NAMES.map((name) => join(folder, name + suffix))));
	return [...onPath, ...installed(env, platform), ...downloaded(platform, home)].find(runs);
}

/** What a page test says where the machine has no Chromium. */
export const NO_CHROMIUM =
	"a page test needs Chrome or Chromium, and none was found: install one (`npx playwright install chromium`), or name its binary in CHROMIUM_BIN";

function installed(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
	if (platform === "darwin")
		return ["Google Chrome", "Chromium"].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
	if (platform !== "win32") return [];
	return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].flatMap((folder) =>
		folder === undefined ? [] : [join(folder, "Google", "Chrome", "Application", "chrome.exe")],
	);
}

function downloaded(platform: NodeJS.Platform, home: string): string[] {
	const [cache, binary] = PLAYWRIGHT[platform] ?? [];
	if (cache === undefined) return [];
	let folders: string[];
	try {
		folders = readdirSync(join(home, cache));
	} catch {
		return [];
	}
	const revision = (folder: string) => Number(folder.slice("chromium-".length));
	const found = folders.filter((folder) => /^chromium-\d+$/.test(folder)).sort((a, b) => revision(b) - revision(a));
	return found.map((folder) => join(home, cache, folder, binary!));
}

function runs(path: string): boolean {
	try {
		accessSync(path, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}
