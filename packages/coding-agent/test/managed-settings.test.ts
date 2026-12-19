import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
	MANAGED_PREFERENCES_DOMAIN,
	readManagedPreferences,
	readSystemSettings,
	systemSettingsPath,
} from "../src/core/managed-settings.ts";

const plist = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${body}
</dict></plist>
`;

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

function tempRoot(): string {
	const root = mkdtempSync(join(tmpdir(), "pi-managed-"));
	roots.push(root);
	return root;
}

describe("readSystemSettings", () => {
	it("selects the system settings path per platform", () => {
		expect(systemSettingsPath("darwin")).toBe("/Library/Application Support/pi/settings.json");
		expect(systemSettingsPath("linux")).toBe("/etc/pi/settings.json");
	});

	it("reads nothing from a missing file", () => {
		expect(readSystemSettings(join(tempRoot(), "settings.json"))).toEqual({ kind: "absent" });
	});

	it("reads a settings object, also with a UTF-8 BOM", () => {
		const path = join(tempRoot(), "settings.json");
		writeFileSync(path, `﻿${JSON.stringify({ defaultProvider: "system" })}`);
		expect(readSystemSettings(path)).toEqual({ kind: "loaded", path, settings: { defaultProvider: "system" } });
	});

	it("reports a file that is not a JSON object", () => {
		const path = join(tempRoot(), "settings.json");
		writeFileSync(path, "not-json");
		expect(readSystemSettings(path)).toMatchObject({ kind: "invalid", path });
		writeFileSync(path, "[]");
		expect(readSystemSettings(path)).toMatchObject({
			kind: "invalid",
			path,
			error: new Error("Expected a JSON object"),
		});
	});
});

describe("readManagedPreferences", () => {
	function writePlist(root: string, dir: string, body: string): string {
		mkdirSync(join(root, dir), { recursive: true });
		const path = join(root, dir, `${MANAGED_PREFERENCES_DOMAIN}.plist`);
		writeFileSync(path, body);
		return path;
	}

	it("reads nothing off macOS", () => {
		const root = tempRoot();
		writePlist(root, "user", plist("<key>defaultProvider</key><string>managed</string>"));
		expect(readManagedPreferences({ platform: "linux", root, user: "user" })).toEqual({ kind: "absent" });
	});

	it.skipIf(process.platform !== "darwin")("prefers the per-user plist and drops profile metadata", () => {
		const root = tempRoot();
		const machinePath = writePlist(root, "", plist("<key>defaultProvider</key><string>machine</string>"));
		expect(readManagedPreferences({ root, user: "user" })).toEqual({
			kind: "loaded",
			path: machinePath,
			settings: { defaultProvider: "machine" },
		});

		const userPath = writePlist(
			root,
			"user",
			plist(
				"<key>PayloadUUID</key><string>abc</string><key>_manualProfile</key><true/><key>defaultProvider</key><string>user</string><key>packages</key><array><string>npm:locked</string></array>",
			),
		);
		expect(readManagedPreferences({ root, user: "user" })).toEqual({
			kind: "loaded",
			path: userPath,
			settings: { defaultProvider: "user", packages: ["npm:locked"] },
		});
	});

	it.skipIf(process.platform !== "darwin")("reports an unreadable plist instead of falling back", () => {
		const root = tempRoot();
		writePlist(root, "", plist("<key>defaultProvider</key><string>machine</string>"));
		const userPath = writePlist(root, "user", "not a plist");
		expect(readManagedPreferences({ root, user: "user" })).toMatchObject({ kind: "invalid", path: userPath });
	});
});
