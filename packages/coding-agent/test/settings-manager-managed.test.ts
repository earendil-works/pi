import { mkdirSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManagedSettingsRead } from "../src/core/managed-settings.ts";
import { DefaultPackageManager } from "../src/core/package-manager.ts";
import { InMemorySettingsStorage, type Settings, SettingsManager } from "../src/core/settings-manager.ts";

const reads = vi.hoisted(() => ({
	system: { kind: "absent" } as ManagedSettingsRead,
	preferences: { kind: "absent" } as ManagedSettingsRead,
}));

vi.mock("../src/core/managed-settings.ts", () => ({
	readSystemSettings: () => reads.system,
	readManagedPreferences: () => reads.preferences,
}));

function storageWith(global: Settings, project: Settings): InMemorySettingsStorage {
	const storage = new InMemorySettingsStorage();
	storage.withLock("global", () => JSON.stringify(global));
	storage.withLock("project", () => JSON.stringify(project));
	return storage;
}

describe("SettingsManager managed settings", () => {
	const roots: string[] = [];

	afterEach(() => {
		reads.system = { kind: "absent" };
		reads.preferences = { kind: "absent" };
		for (const root of roots.splice(0)) {
			rmSync(root, { recursive: true, force: true });
		}
	});

	function createFromDisk(): SettingsManager {
		const root = mkdtempSync(join(tmpdir(), "pi-managed-"));
		roots.push(root);
		return SettingsManager.create(root, join(root, "agent"));
	}

	it("win over user, project, and override values, and survive a user write", async () => {
		const manager = SettingsManager.fromStorage(
			storageWith({ defaultProvider: "user", theme: "dark" }, { defaultProvider: "project", theme: "light" }),
			{ managedSettings: { defaultProvider: "managed" } },
		);
		manager.applyOverrides({ defaultProvider: "override", theme: "override" });
		expect(manager.getDefaultProvider()).toBe("managed");
		expect(manager.getSettings().theme).toBe("override");

		manager.setDefaultProvider("changed");
		await manager.flush();
		expect(manager.getGlobalSettings().defaultProvider).toBe("changed");
		expect(manager.getDefaultProvider()).toBe("managed");
	});

	it("leave every setting to the user and project when empty", () => {
		const manager = SettingsManager.fromStorage(storageWith({ theme: "dark" }, { defaultProvider: "project" }));
		expect(manager.getSettings()).toMatchObject({ theme: "dark", defaultProvider: "project" });
	});

	it("give a global-only setting its managed value and ignore the project value", () => {
		const storage = storageWith({ defaultProjectTrust: "always" }, { defaultProjectTrust: "never" });
		expect(SettingsManager.fromStorage(storage).getDefaultProjectTrust()).toBe("always");
		const managed = SettingsManager.fromStorage(storage, { managedSettings: { defaultProjectTrust: "never" } });
		expect(managed.getDefaultProjectTrust()).toBe("never");
		expect(managed.getGlobalOrManagedSetting("defaultProjectTrust")).toBe("never");
	});

	it("are read from disk by create, with the plist over the system file", () => {
		reads.system = {
			kind: "loaded",
			path: "/etc/pi/settings.json",
			settings: { defaultProvider: "system", theme: "system" },
		};
		reads.preferences = { kind: "loaded", path: "/plist", settings: { defaultProvider: "plist" } };
		const manager = createFromDisk();
		expect(manager.getManagedSettings()).toEqual({ defaultProvider: "plist", theme: "system" });
		expect(manager.getDefaultProvider()).toBe("plist");
	});

	it("report an invalid managed file and keep the other source", () => {
		reads.system = { kind: "invalid", path: "/etc/pi/settings.json", error: new Error("Expected a JSON object") };
		reads.preferences = { kind: "loaded", path: "/plist", settings: { defaultProvider: "plist" } };
		const manager = createFromDisk();
		expect(manager.getDefaultProvider()).toBe("plist");
		expect(manager.drainErrors()).toEqual([
			{ scope: "managed", path: "/etc/pi/settings.json", error: new Error("Expected a JSON object") },
		]);
	});

	it("are read again on reload", async () => {
		const manager = createFromDisk();
		expect(manager.getDefaultProvider()).toBeUndefined();
		reads.preferences = { kind: "loaded", path: "/plist", settings: { defaultProvider: "plist" } };
		await manager.reload();
		expect(manager.getDefaultProvider()).toBe("plist");
	});
});

describe("DefaultPackageManager managed settings", () => {
	let root: string;
	let previousOffline: string | undefined;

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "pi-pkg-managed-"));
		mkdirSync(join(root, "agent"), { recursive: true });
		previousOffline = process.env.PI_OFFLINE;
		process.env.PI_OFFLINE = "1";
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
		if (previousOffline === undefined) delete process.env.PI_OFFLINE;
		else process.env.PI_OFFLINE = previousOffline;
	});

	function packageManagerWith(managedSettings: Settings): DefaultPackageManager {
		const settingsManager = SettingsManager.fromStorage(
			storageWith(
				{ packages: ["npm:user"], extensions: ["-builtin:llama.cpp"] },
				{ packages: ["npm:project"], extensions: ["+builtin:llama.cpp"] },
			),
			{ managedSettings },
		);
		return new DefaultPackageManager({
			cwd: root,
			agentDir: join(root, "agent"),
			settingsManager,
			builtinExtensions: ["mcp", "llama.cpp"],
		});
	}

	it("replace the user and project package and extension lists", async () => {
		const packageManager = packageManagerWith({ packages: ["npm:locked"], extensions: ["-builtin:mcp"] });
		expect(packageManager.listConfiguredPackages().map((pkg) => [pkg.source, pkg.scope])).toEqual([
			["npm:locked", "user"],
		]);
		const builtins = (await packageManager.resolve()).extensions
			.filter((resource) => resource.metadata.source === "builtin")
			.map((resource) => [resource.path, resource.enabled]);
		expect(builtins).toEqual([
			["builtin:mcp", false],
			["builtin:llama.cpp", true],
		]);
	});

	it("make update target the managed packages", async () => {
		const packageManager = packageManagerWith({ packages: ["npm:locked"] });
		await expect(packageManager.update("npm:locked")).resolves.toBeUndefined();
		await expect(packageManager.update("npm:user")).rejects.toThrow("No matching package found for npm:user");
	});
});
