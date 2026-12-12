// Reads the settings an administrator manages: the system settings file and, on macOS, the MDM managed-preferences plist.
import { spawnSync } from "child_process";
import { existsSync, readFileSync } from "fs";
import { userInfo } from "os";
import { join } from "path";
import { stripBom } from "../utils/text.ts";

export const MANAGED_PREFERENCES_DOMAIN = "ai.pi.managed";

/** The outcome of reading one managed settings source. */
export type ManagedSettingsRead =
	| { kind: "absent" }
	| { kind: "loaded"; path: string; settings: Record<string, unknown> }
	| { kind: "invalid"; path: string; error: unknown };

/** System settings file, below the managed plist and above user and project settings. */
export function systemSettingsPath(platform: NodeJS.Platform = process.platform): string {
	switch (platform) {
		case "darwin":
			return "/Library/Application Support/pi/settings.json";
		case "win32":
			return join(process.env.ProgramData || "C:\\ProgramData", "pi", "settings.json");
		default:
			return "/etc/pi/settings.json";
	}
}

/** Read the system settings file. */
export function readSystemSettings(path: string = systemSettingsPath()): ManagedSettingsRead {
	if (!existsSync(path)) return { kind: "absent" };
	try {
		return { kind: "loaded", path, settings: parseSettingsObject(readFileSync(path, "utf8")) };
	} catch (error) {
		return { kind: "invalid", path, error };
	}
}

export interface ManagedPreferencesReadOptions {
	platform?: NodeJS.Platform;
	root?: string;
	user?: string;
}

/**
 * Read the managed-preferences plist for `ai.pi.managed`.
 * The per-user file wins over the machine file; the two are not merged. Other platforms have none.
 */
export function readManagedPreferences(options: ManagedPreferencesReadOptions = {}): ManagedSettingsRead {
	if ((options.platform ?? process.platform) !== "darwin") return { kind: "absent" };
	const root = options.root ?? "/Library/Managed Preferences";
	const file = `${MANAGED_PREFERENCES_DOMAIN}.plist`;
	const path = [join(root, options.user ?? userInfo().username, file), join(root, file)].find(existsSync);
	if (!path) return { kind: "absent" };
	try {
		// Absolute path: a `plutil` earlier on PATH must not be able to replace managed settings.
		const result = spawnSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", path], { encoding: "utf8" });
		if (result.error) throw result.error;
		if (result.status !== 0) throw new Error(`plutil could not read the plist: ${result.stderr.trim()}`);
		const settings = parseSettingsObject(result.stdout);
		for (const key of Object.keys(settings)) {
			if (key.startsWith("Payload") || key === "_manualProfile") delete settings[key];
		}
		return { kind: "loaded", path, settings };
	} catch (error) {
		return { kind: "invalid", path, error };
	}
}

function parseSettingsObject(text: string): Record<string, unknown> {
	const parsed: unknown = JSON.parse(stripBom(text));
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw new Error("Expected a JSON object");
	}
	return parsed as Record<string, unknown>;
}
