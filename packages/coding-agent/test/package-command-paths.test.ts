import {
	chmodSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { ModelsError } from "@earendil-works/pi-ai";
import lockfile from "proper-lockfile";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENV_AGENT_DIR, PACKAGE_NAME, VERSION } from "../src/config.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";
import { DefaultPackageManager, type ResolvedPaths } from "../src/core/package-manager.ts";
import { InMemorySettingsStorage, SettingsManager } from "../src/core/settings-manager.ts";
import { ProjectTrustStore } from "../src/core/trust-manager.ts";
import { main } from "../src/main.ts";
import { ConfigSelectorComponent } from "../src/modes/interactive/components/config-selector.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";
import { handlePackageCommand } from "../src/package-manager-cli.ts";
import { allowNetwork } from "./test-network-env.ts";

describe("package commands", () => {
	let tempDir: string;
	let agentDir: string;
	let projectDir: string;
	let packageDir: string;
	let originalCwd: string;
	let originalAgentDir: string | undefined;
	let originalPiPackageDir: string | undefined;
	let originalPath: string | undefined;
	let originalExitCode: typeof process.exitCode;
	let originalExecPath: string;

	function getNewerPatchVersion(): string {
		const [major = "0", minor = "0", patch = "0"] = VERSION.split(".");
		return `${major}.${minor}.${Number.parseInt(patch, 10) + 1}`;
	}

	function prepareManagedInstall(
		targetVersion: string,
		npmExitCode = 0,
		stagedPiUsesNode = false,
	): { managedRoot: string; npmRecordPath: string } {
		const managedRoot = join(agentDir, "install");
		const activeRelease = join(managedRoot, "releases", VERSION);
		const selfPackageDir = join(activeRelease, "node_modules", ...PACKAGE_NAME.split("/"));
		mkdirSync(selfPackageDir, { recursive: true });
		writeFileSync(join(activeRelease, "active.txt"), "active");
		writeFileSync(join(managedRoot, "current-version"), `${VERSION}\n`);
		writeFileSync(
			join(managedRoot, "managed-install.json"),
			`${JSON.stringify({ kind: "pi-managed-install", schemaVersion: 1, layout: "releases-v1" })}\n`,
		);

		const binDir = join(tempDir, "managed-bin");
		const fakeNpmPath = join(tempDir, "managed-npm.cjs");
		const npmRecordPath = join(tempDir, "managed-npm-record.json");
		mkdirSync(binDir, { recursive: true });
		writeFileSync(
			fakeNpmPath,
			`const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(npmRecordPath)}, JSON.stringify(args));
if (${npmExitCode} !== 0) process.exit(${npmExitCode});
const binDir = path.join(process.cwd(), "node_modules", ".bin");
fs.mkdirSync(binDir, { recursive: true });
const piPath = path.join(binDir, process.platform === "win32" ? "pi.cmd" : "pi");
fs.writeFileSync(
	piPath,
	process.platform === "win32"
		? "@echo off\\r\\necho ${targetVersion}\\r\\n"
		: ${stagedPiUsesNode}
			? "#!/usr/bin/env node\\nconsole.log('${targetVersion}')\\n"
			: "#!/bin/sh\\nprintf '%s\\n' ${targetVersion}\\n",
);
if (process.platform !== "win32") fs.chmodSync(piPath, 0o755);
`,
		);
		const npmPath = join(binDir, process.platform === "win32" ? "npm.cmd" : "npm");
		writeFileSync(
			npmPath,
			process.platform === "win32"
				? `@echo off\r\n"${originalExecPath}" "${fakeNpmPath}" %*\r\n`
				: `#!/bin/sh\nexec "${originalExecPath}" "${fakeNpmPath}" "$@"\n`,
		);
		chmodSync(npmPath, 0o755);

		vi.stubEnv("PI_INSTALLER_API_BASE", "https://example.test/api/installer/releases");
		vi.stubEnv("PI_MANAGED_INSTALL_ROOT", managedRoot);
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		process.env.PATH = `${binDir}${delimiter}${originalPath ?? ""}`;
		return { managedRoot, npmRecordPath };
	}

	function mockManagedUpdate(targetVersion: string): void {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: string | URL | Request) => {
				const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
				if (url === "https://pi.dev/api/latest-version") {
					return Response.json({ packageName: PACKAGE_NAME, version: targetVersion });
				}
				const releaseUrl = `https://example.test/api/installer/releases/${targetVersion}`;
				if (url === `${releaseUrl}/package.json` || url === `${releaseUrl}/package-lock.json`) {
					return Response.json({});
				}
				throw new Error(`Unexpected fetch: ${url}`);
			}),
		);
	}

	async function runPackageCommandDirectly(args: string[]): Promise<void> {
		expect(await handlePackageCommand(args)).toBe(true);
	}

	function extensionPaths(
		packageRoot: string,
		source: string,
		scope: "user" | "project",
		names: string[],
	): ResolvedPaths {
		return {
			extensions: names.map((name) => ({
				path: join(packageRoot, "extensions", name),
				enabled: true,
				metadata: { source, scope, origin: "package", baseDir: packageRoot },
			})),
			skills: [],
			prompts: [],
			themes: [],
		};
	}

	beforeEach(() => {
		allowNetwork();
		tempDir = join(tmpdir(), `pi-package-commands-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		agentDir = join(tempDir, "agent");
		projectDir = join(tempDir, "project");
		packageDir = join(tempDir, "local-package");
		mkdirSync(agentDir, { recursive: true });
		mkdirSync(projectDir, { recursive: true });
		mkdirSync(packageDir, { recursive: true });

		originalCwd = process.cwd();
		originalAgentDir = process.env[ENV_AGENT_DIR];
		originalPiPackageDir = process.env.PI_PACKAGE_DIR;
		originalPath = process.env.PATH;
		originalExitCode = process.exitCode;
		originalExecPath = process.execPath;
		process.exitCode = undefined;
		vi.spyOn(process, "exit").mockImplementation(((code?: string | number | null) => {
			if (code === undefined || code === null || Number(code) === 0) {
				process.exitCode = undefined;
			} else {
				process.exitCode = code;
			}
			return undefined as never;
		}) as typeof process.exit);
		process.env[ENV_AGENT_DIR] = agentDir;
		process.chdir(projectDir);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
		process.chdir(originalCwd);
		process.exitCode = originalExitCode;
		if (originalAgentDir === undefined) {
			delete process.env[ENV_AGENT_DIR];
		} else {
			process.env[ENV_AGENT_DIR] = originalAgentDir;
		}
		if (originalPiPackageDir === undefined) {
			delete process.env.PI_PACKAGE_DIR;
		} else {
			process.env.PI_PACKAGE_DIR = originalPiPackageDir;
		}
		if (originalPath === undefined) {
			delete process.env.PATH;
		} else {
			process.env.PATH = originalPath;
		}
		Object.defineProperty(process, "execPath", { value: originalExecPath, configurable: true });
		rmSync(tempDir, { recursive: true, force: true });
	});

	it("should persist global relative local package paths relative to settings.json", async () => {
		const relativePkgDir = join(projectDir, "packages", "local-package");
		mkdirSync(relativePkgDir, { recursive: true });

		await main(["install", "./packages/local-package"]);

		const settingsPath = join(agentDir, "settings.json");
		const settings = JSON.parse(readFileSync(settingsPath, "utf-8")) as { packages?: string[] };
		expect(settings.packages?.length).toBe(1);
		const stored = settings.packages?.[0] ?? "";
		const resolvedFromSettings = realpathSync(join(agentDir, stored));
		expect(resolvedFromSettings).toBe(realpathSync(relativePkgDir));
	});

	it("should remove local packages using a path with a trailing slash", async () => {
		await main(["install", `${packageDir}/`]);

		const settingsPath = join(agentDir, "settings.json");
		const installedSettings = JSON.parse(readFileSync(settingsPath, "utf-8")) as { packages?: string[] };
		expect(installedSettings.packages?.length).toBe(1);

		await main(["remove", `${packageDir}/`]);

		const removedSettings = JSON.parse(readFileSync(settingsPath, "utf-8")) as { packages?: string[] };
		expect(removedSettings.packages ?? []).toHaveLength(0);
	});

	it("skips untrusted project package settings", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["list"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("No packages installed.");
			expect(stdout).not.toContain("Project packages:");
		} finally {
			logSpy.mockRestore();
		}
	});

	it("uses remembered project trust for list", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		new ProjectTrustStore(agentDir).set(projectDir, true);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["list"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("Project packages:");
			expect(stdout).toContain("npm:@project/pkg");
			expect(stdout).not.toContain("No packages installed.");
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("overrides remembered trust for list with --no-approve", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		new ProjectTrustStore(agentDir).set(projectDir, true);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["list", "--no-approve"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("No packages installed.");
			expect(stdout).not.toContain("Project packages:");
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("approves project trust for list with --approve", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["list", "--approve"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("Project packages:");
			expect(stdout).toContain("npm:@project/pkg");
			expect(stdout).not.toContain("No packages installed.");
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("uses default project trust for list", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always" }));
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["list"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("Project packages:");
			expect(stdout).toContain("npm:@project/pkg");
			expect(stdout).not.toContain("No packages installed.");
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("uses project_trust extensions for package commands", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(
				main(["list"], {
					extensionFactories: [
						(pi) => {
							pi.on("project_trust", () => ({ trusted: "yes" }));
						},
					],
				}),
			).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("Project packages:");
			expect(stdout).toContain("npm:@project/pkg");
			expect(stdout).not.toContain("No packages installed.");
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("does not prompt or ask extensions for project trust during update", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always" }));
		const fakeNpmPath = join(tempDir, "fake-project-npm.cjs");
		const recordPath = join(tempDir, "project-update.json");
		writeFileSync(
			fakeNpmPath,
			`const fs=require("node:fs");fs.writeFileSync(${JSON.stringify(recordPath)},JSON.stringify(process.argv.slice(2)));`,
		);
		writeFileSync(
			join(projectDir, ".pi", "settings.json"),
			JSON.stringify({ packages: ["npm:fake-package"], npmCommand: [originalExecPath, fakeNpmPath] }),
		);
		let projectTrustCalled = false;
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(
				main(["update", "--extensions"], {
					extensionFactories: [
						(pi) => {
							pi.on("project_trust", () => {
								projectTrustCalled = true;
								return { trusted: "yes" };
							});
						},
					],
				}),
			).resolves.toBeUndefined();

			expect(projectTrustCalled).toBe(false);
			expect(existsSync(recordPath)).toBe(false);
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	/** Install `npm:fake-package` at `installedVersion` with an npm whose registry reports `registryVersion`. */
	function prepareStaleNpmPackage(installedVersion: string, registryVersion: string): void {
		const installedPath = join(agentDir, "npm", "node_modules", "fake-package");
		mkdirSync(installedPath, { recursive: true });
		writeFileSync(
			join(installedPath, "package.json"),
			JSON.stringify({ name: "fake-package", version: installedVersion }),
		);
		// `npm view` reports the newer version, but `npm install` succeeds without changing anything.
		const fakeNpmPath = join(tempDir, "fake-stale-npm.cjs");
		writeFileSync(
			fakeNpmPath,
			`if (process.argv.includes("view")) console.log(${JSON.stringify(JSON.stringify(registryVersion))});`,
		);
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ packages: ["npm:fake-package"], npmCommand: [originalExecPath, fakeNpmPath] }),
		);
	}

	it("does not report packages as up to date when npm left an older version installed", async () => {
		prepareStaleNpmPackage("1.2.0", "1.3.0");
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

		await expect(main(["update", "--extensions"])).resolves.toBeUndefined();

		const progress = stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("");
		const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
		expect(progress).toContain("npm:fake-package is still 1.2.0 (registry reports 1.3.0)");
		expect(stdout).toContain("No packages were updated, see the warnings above");
		expect(stdout).not.toContain("up to date");
	});

	it("does not report packages as up to date in offline mode", async () => {
		prepareStaleNpmPackage("1.2.0", "1.3.0");
		// main() writes both variables in offline mode; stubbing them lets afterEach restore them.
		vi.stubEnv("PI_OFFLINE", "1");
		vi.stubEnv("PI_SKIP_VERSION_CHECK", "1");
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		await expect(main(["update", "--extensions"])).resolves.toBeUndefined();

		const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
		expect(stdout).toContain("Skipped package updates (offline mode)");
		expect(stdout).not.toContain("up to date");
	});

	it("uses saved project trust during update", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		const fakeNpmPath = join(tempDir, "fake-trusted-project-npm.cjs");
		const recordPath = join(tempDir, "trusted-project-update.json");
		writeFileSync(
			fakeNpmPath,
			`const fs=require("node:fs");fs.writeFileSync(${JSON.stringify(recordPath)},JSON.stringify(process.argv.slice(2)));`,
		);
		writeFileSync(
			join(projectDir, ".pi", "settings.json"),
			JSON.stringify({ packages: ["npm:fake-package"], npmCommand: [originalExecPath, fakeNpmPath] }),
		);
		new ProjectTrustStore(agentDir).set(projectDir, true);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["update", "--extensions"])).resolves.toBeUndefined();

			expect(existsSync(recordPath)).toBe(true);
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("lets trust.json override default project trust", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always" }));
		writeFileSync(join(projectDir, ".pi", "settings.json"), JSON.stringify({ packages: ["npm:@project/pkg"] }));
		new ProjectTrustStore(agentDir).set(projectDir, false);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["list"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("No packages installed.");
			expect(stdout).not.toContain("Project packages:");
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
		}
	});

	it("blocks local package changes when project is untrusted", async () => {
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(join(projectDir, ".pi", "settings.json"), "{}");
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(main(["install", "-l", "./local-package"])).resolves.toBeUndefined();

			const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stderr).toContain("Project is not trusted. Use --approve to modify local package config.");
			expect(process.exitCode).toBe(1);
		} finally {
			errorSpy.mockRestore();
		}
	});

	it("allows local package install to initialize fresh project settings", async () => {
		await main(["install", "-l", packageDir]);

		const settingsPath = join(projectDir, ".pi", "settings.json");
		const settings = JSON.parse(readFileSync(settingsPath, "utf-8")) as { packages?: string[] };
		expect(settings.packages?.length).toBe(1);
		const stored = settings.packages?.[0] ?? "";
		expect(realpathSync(join(projectDir, ".pi", stored))).toBe(realpathSync(packageDir));
		expect(process.exitCode).toBeUndefined();
	});

	it("shows install subcommand help", async () => {
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(main(["install", "--help"])).resolves.toBeUndefined();

			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain("Usage:");
			expect(stdout).toContain("pi install <source> [-l]");
			expect(errorSpy).not.toHaveBeenCalled();
			expect(process.exitCode).toBeUndefined();
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("refreshes only model catalogs with update --models", async () => {
		const refresh = vi.fn(async () => ({ aborted: false, errors: new Map<string, Error>() }));
		const create = vi.spyOn(ModelRuntime, "create").mockResolvedValue({ refresh } as unknown as ModelRuntime);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--models"])).resolves.toBeUndefined();

		expect(create).toHaveBeenCalledWith({
			authPath: join(agentDir, "auth.json"),
			modelsPath: join(agentDir, "models.json"),
			allowModelNetwork: false,
			signal: expect.any(AbortSignal),
		});
		expect(refresh).toHaveBeenCalledWith({
			allowNetwork: true,
			force: true,
			signal: expect.any(AbortSignal),
		});
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain("Model catalogs refreshed");
		expect(errorSpy).not.toHaveBeenCalled();
		expect(process.exitCode).toBeUndefined();
	});

	it("warns about a stale provider login during update --models and keeps the refresh successful", async () => {
		const errors = new Map<string, Error>([
			["radius", new ModelsError("oauth", "OAuth refresh failed for radius", { cause: new Error("invalid_grant") })],
		]);
		const refresh = vi.fn(async () => ({ aborted: false, errors }));
		vi.spyOn(ModelRuntime, "create").mockResolvedValue({ refresh } as unknown as ModelRuntime);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--models"])).resolves.toBeUndefined();

		const warnings = warnSpy.mock.calls.map(([message]) => String(message)).join("\n");
		expect(warnings).toContain("skipped model catalog for radius: OAuth refresh failed for radius: invalid_grant");
		expect(warnings).toContain("pi auth login radius");
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain("Model catalogs refreshed");
		expect(errorSpy).not.toHaveBeenCalled();
		expect(process.exitCode).toBeUndefined();
	});

	it("fails update --models when a catalog refresh fails for a reason other than a stale login", async () => {
		const errors = new Map<string, Error>([
			["radius", new ModelsError("oauth", "OAuth refresh failed for radius")],
			["openrouter", new Error("OpenRouter model list request failed: 500")],
		]);
		const refresh = vi.fn(async () => ({ aborted: false, errors }));
		vi.spyOn(ModelRuntime, "create").mockResolvedValue({ refresh } as unknown as ModelRuntime);
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--models"])).resolves.toBeUndefined();

		const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
		expect(stderr).toContain(
			"Could not refresh model catalogs: openrouter: OpenRouter model list request failed: 500",
		);
		expect(stderr).not.toContain("radius");
		expect(process.exitCode).toBe(1);
	});

	it("rejects update --models combined with another update target", async () => {
		const create = vi.spyOn(ModelRuntime, "create");
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--models", "--self"])).resolves.toBeUndefined();

		expect(create).not.toHaveBeenCalled();
		expect(errorSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			"--models cannot be combined with --self",
		);
		expect(process.exitCode).toBe(1);
	});

	it("cycles project package overrides in config local mode", async () => {
		const storage = new InMemorySettingsStorage();
		storage.withLock("global", () => JSON.stringify({ packages: ["npm:pi-tools"] }));
		const settingsManager = SettingsManager.fromStorage(storage, { projectTrusted: true });
		const resolvedPaths = extensionPaths(join(tempDir, "pkg"), "npm:pi-tools", "user", ["bar.ts"]);
		const selector = new ConfigSelectorComponent(
			{ global: resolvedPaths, project: resolvedPaths },
			settingsManager,
			projectDir,
			agentDir,
			() => {},
			() => {},
			() => {},
			24,
			"project",
		);

		selector.getResourceList().handleInput(" ");
		expect(settingsManager.getProjectSettings().packages).toEqual([
			{ source: "npm:pi-tools", autoload: false, extensions: ["-extensions/bar.ts"] },
		]);

		selector.getResourceList().handleInput(" ");
		expect(settingsManager.getProjectSettings().packages).toEqual([
			{ source: "npm:pi-tools", autoload: false, extensions: ["+extensions/bar.ts"] },
		]);

		selector.getResourceList().handleInput(" ");
		expect(settingsManager.getProjectSettings().packages).toEqual([]);
	});

	it("toggles built-in extensions in config global mode", async () => {
		const settingsManager = SettingsManager.fromStorage(new InMemorySettingsStorage(), { projectTrusted: true });
		const resolvedPaths = await new DefaultPackageManager({
			cwd: projectDir,
			agentDir,
			settingsManager,
			builtinExtensions: ["llama.cpp", "mcp"],
		}).resolve();
		const selector = new ConfigSelectorComponent(
			{ global: resolvedPaths, project: resolvedPaths },
			settingsManager,
			projectDir,
			agentDir,
			() => {},
			() => {},
			() => {},
			24,
			"global",
		);

		const list = selector.getResourceList();
		initTheme("dark");
		expect(list.render(80).join("\n")).toContain("Built-in");
		expect(list.render(80).join("\n")).toContain("llama.cpp");
		list.handleInput(" ");
		expect(settingsManager.getGlobalSettings().extensions).toEqual(["-builtin:llama.cpp"]);
		list.handleInput(" ");
		expect(settingsManager.getGlobalSettings().extensions).toEqual(["+builtin:llama.cpp"]);
	});

	it("cycles project built-in extension overrides in config local mode", async () => {
		const storage = new InMemorySettingsStorage();
		storage.withLock("global", () => JSON.stringify({ extensions: ["-builtin:mcp"] }));
		const settingsManager = SettingsManager.fromStorage(storage, { projectTrusted: true });
		const resolvedPaths = await new DefaultPackageManager({
			cwd: projectDir,
			agentDir,
			settingsManager,
			builtinExtensions: ["mcp"],
		}).resolve();
		const selector = new ConfigSelectorComponent(
			{ global: resolvedPaths, project: resolvedPaths },
			settingsManager,
			projectDir,
			agentDir,
			() => {},
			() => {},
			() => {},
			24,
			"project",
		);

		const list = selector.getResourceList();
		list.handleInput(" ");
		expect(settingsManager.getProjectSettings().extensions).toEqual(["+builtin:mcp"]);
		list.handleInput(" ");
		expect(settingsManager.getProjectSettings().extensions).toEqual(["-builtin:mcp"]);
		list.handleInput(" ");
		expect(settingsManager.getProjectSettings().extensions).toEqual([]);
	});

	it("shows a friendly error for unknown install options", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(main(["install", "--unknown"])).resolves.toBeUndefined();

			const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stderr).toContain('Unknown option --unknown for "install".');
			expect(stderr).toContain('Use "pi --help" or "pi install <source> [-l] [--approve|--no-approve]".');
			expect(process.exitCode).toBe(1);
		} finally {
			errorSpy.mockRestore();
		}
	});

	it("shows a friendly error for missing install source", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(main(["install"])).resolves.toBeUndefined();

			const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stderr).toContain("Missing install source.");
			expect(stderr).toContain("Usage: pi install <source> [-l]");
			expect(stderr).not.toContain("at ");
			expect(process.exitCode).toBe(1);
		} finally {
			errorSpy.mockRestore();
		}
	});

	it("allows explicit self-update checks when automatic version checks are disabled", async () => {
		const previousSkipVersionCheck = process.env.PI_SKIP_VERSION_CHECK;
		process.env.PI_SKIP_VERSION_CHECK = "1";
		const fetchMock = vi.fn(async () => Response.json({ version: VERSION }));
		vi.stubGlobal("fetch", fetchMock);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(fetchMock).toHaveBeenCalledOnce();
			expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
				`pi is already up to date (v${VERSION})`,
			);
			expect(errorSpy).not.toHaveBeenCalled();
			expect(process.exitCode).toBeUndefined();
		} finally {
			if (previousSkipVersionCheck === undefined) {
				delete process.env.PI_SKIP_VERSION_CHECK;
			} else {
				process.env.PI_SKIP_VERSION_CHECK = previousSkipVersionCheck;
			}
		}
	});

	it("retries a transient self-update version check", async () => {
		const previousSkipVersionCheck = process.env.PI_SKIP_VERSION_CHECK;
		delete process.env.PI_SKIP_VERSION_CHECK;
		const fetchMock = vi
			.fn()
			.mockRejectedValueOnce(new Error("fetch failed"))
			.mockRejectedValueOnce(new Error("fetch failed"))
			.mockResolvedValueOnce(Response.json({ version: VERSION }));
		vi.stubGlobal("fetch", fetchMock);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();
			expect(fetchMock).toHaveBeenCalledTimes(3);
			expect(errorSpy).not.toHaveBeenCalled();
		} finally {
			if (previousSkipVersionCheck === undefined) delete process.env.PI_SKIP_VERSION_CHECK;
			else process.env.PI_SKIP_VERSION_CHECK = previousSkipVersionCheck;
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("updates installer-managed Pi through a staged immutable release", async () => {
		const targetVersion = getNewerPatchVersion();
		const { managedRoot, npmRecordPath } = prepareManagedInstall(targetVersion);
		const abandonedStage = join(managedRoot, "staging", "update-abandoned");
		mkdirSync(abandonedStage, { recursive: true });
		writeFileSync(join(abandonedStage, "partial"), "partial");
		const abandonedLock = join(managedRoot, "update.lock");
		mkdirSync(abandonedLock);
		utimesSync(abandonedLock, new Date(0), new Date(0));
		mockManagedUpdate(targetVersion);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(readFileSync(join(managedRoot, "current-version"), "utf8")).toBe(`${targetVersion}\n`);
		expect(existsSync(join(managedRoot, "releases", targetVersion))).toBe(true);
		expect(existsSync(join(managedRoot, "releases", VERSION, "active.txt"))).toBe(true);
		expect(readdirSync(join(managedRoot, "staging"))).toEqual([]);
		expect(JSON.parse(readFileSync(npmRecordPath, "utf8")) as string[]).toEqual(
			expect.arrayContaining(["ci", "--ignore-scripts"]),
		);
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			`Updated pi from ${VERSION} to ${targetVersion}`,
		);
		expect(errorSpy).not.toHaveBeenCalled();
		expect(process.exitCode).toBeUndefined();
	});

	it("accepts a managed install marker with a UTF-8 BOM", async () => {
		const targetVersion = getNewerPatchVersion();
		const { managedRoot } = prepareManagedInstall(targetVersion);
		writeFileSync(
			join(managedRoot, "managed-install.json"),
			`\uFEFF${JSON.stringify({ kind: "pi-managed-install", schemaVersion: 1, layout: "releases-v1" })}\r\n`,
		);
		mockManagedUpdate(targetVersion);
		vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(readFileSync(join(managedRoot, "current-version"), "utf8")).toBe(`${targetVersion}\n`);
		expect(errorSpy).not.toHaveBeenCalled();
		expect(process.exitCode).toBeUndefined();
	});

	it("removes older managed releases after an update", async () => {
		// https://github.com/earendil-works/pi/issues/10392
		const targetVersion = getNewerPatchVersion();
		const { managedRoot } = prepareManagedInstall(targetVersion);
		const releasesRoot = join(managedRoot, "releases");
		mkdirSync(join(releasesRoot, "0.0.1", "node_modules"), { recursive: true });
		mkdirSync(join(releasesRoot, "0.0.2-beta.1"), { recursive: true });
		mkdirSync(join(releasesRoot, "not-a-release"), { recursive: true });
		mockManagedUpdate(targetVersion);
		vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(readdirSync(releasesRoot).sort()).toEqual([VERSION, "not-a-release", targetVersion].sort());
		expect(errorSpy).not.toHaveBeenCalled();
		expect(process.exitCode).toBeUndefined();
	});

	it.skipIf(process.platform === "win32")(
		"verifies a managed update with the running Node when an older node is first on PATH",
		async () => {
			// https://github.com/earendil-works/pi/issues/12048
			const targetVersion = getNewerPatchVersion();
			const { managedRoot } = prepareManagedInstall(targetVersion, 0, true);
			const oldNodeDir = join(tempDir, "old-node");
			mkdirSync(oldNodeDir, { recursive: true });
			const oldNodePath = join(oldNodeDir, "node");
			writeFileSync(oldNodePath, "#!/bin/sh\necho 'unsupported old node' >&2\nexit 1\n");
			chmodSync(oldNodePath, 0o755);
			process.env.PATH = `${oldNodeDir}${delimiter}${process.env.PATH ?? ""}`;
			mockManagedUpdate(targetVersion);
			vi.spyOn(console, "log").mockImplementation(() => {});
			const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(errorSpy).not.toHaveBeenCalled();
			expect(readFileSync(join(managedRoot, "current-version"), "utf8")).toBe(`${targetVersion}\n`);
		},
	);

	it("rejects a concurrent managed update", async () => {
		const targetVersion = getNewerPatchVersion();
		const { managedRoot, npmRecordPath } = prepareManagedInstall(targetVersion);
		const releaseLock = await lockfile.lock(join(managedRoot, "update"), { realpath: false });
		mockManagedUpdate(targetVersion);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();
		} finally {
			await releaseLock();
		}

		expect(readFileSync(join(managedRoot, "current-version"), "utf8")).toBe(`${VERSION}\n`);
		expect(existsSync(npmRecordPath)).toBe(false);
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).not.toContain("Updated pi from");
		expect(errorSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			"Another managed Pi update is already running.",
		);
		expect(process.exitCode).toBe(1);
	});

	it("rejects forced managed reinstalls", async () => {
		const targetVersion = getNewerPatchVersion();
		const { npmRecordPath } = prepareManagedInstall(targetVersion);
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self", "--force"])).resolves.toBeUndefined();

		expect(fetchMock).not.toHaveBeenCalled();
		expect(existsSync(npmRecordPath)).toBe(false);
		expect(errorSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			"Managed pi installations do not support --force",
		);
		expect(process.exitCode).toBe(1);
	});

	it.skipIf(process.platform === "win32")("rejects updating the Windows managed install from WSL", async () => {
		// https://github.com/earendil-works/pi/issues/12172
		const targetVersion = getNewerPatchVersion();
		const { managedRoot, npmRecordPath } = prepareManagedInstall(targetVersion);
		writeFileSync(
			join(managedRoot, "managed-install.json"),
			`${JSON.stringify({
				kind: "pi-managed-install",
				schemaVersion: 1,
				layout: "releases-v1",
				entrypoint: { type: "script", path: "C:\\Users\\user\\.pi\\agent\\bin\\pi.cmd" },
			})}\r\n`,
		);
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(fetchMock).not.toHaveBeenCalled();
		expect(existsSync(npmRecordPath)).toBe(false);
		expect(readFileSync(join(managedRoot, "current-version"), "utf8")).toBe(`${VERSION}\n`);
		expect(errorSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			"Running the Windows installation from WSL is unsupported",
		);
		expect(process.exitCode).toBe(1);
	});

	function writeNodeShim(binDir: string, name: string, scriptPath: string): void {
		const shimPath = join(binDir, process.platform === "win32" ? `${name}.cmd` : name);
		writeFileSync(
			shimPath,
			process.platform === "win32"
				? `@echo off\r\n"${originalExecPath}" "${scriptPath}" %*\r\n`
				: `#!/bin/sh\nexec "${originalExecPath}" "${scriptPath}" "$@"\n`,
		);
		chmodSync(shimPath, 0o755);
	}

	/** Put a `pi-wrapper` update command and a `pi` that prints `piVersion` first on PATH. */
	function prepareSelfUpdateCommand(piVersion: string, exitCode = 0): { scriptPath: string; recordPath: string } {
		const binDir = join(tempDir, "self-update-bin");
		const scriptPath = join(tempDir, "self-update.cjs");
		const piScriptPath = join(tempDir, "fake-pi.cjs");
		const recordPath = join(tempDir, "self-update-record.json");
		mkdirSync(binDir, { recursive: true });
		writeFileSync(
			scriptPath,
			`require("node:fs").writeFileSync(${JSON.stringify(recordPath)}, JSON.stringify(process.argv.slice(2)));
process.exit(${exitCode});
`,
		);
		writeFileSync(piScriptPath, `console.log(${JSON.stringify(piVersion)});\n`);
		writeNodeShim(binDir, "pi-wrapper", scriptPath);
		writeNodeShim(binDir, "pi", piScriptPath);
		process.env.PATH = `${binDir}${delimiter}${originalPath ?? ""}`;
		return { scriptPath, recordPath };
	}

	it("runs PI_SELF_UPDATE_COMMAND instead of the managed update and the selfUpdateCommand setting", async () => {
		const targetVersion = getNewerPatchVersion();
		const { npmRecordPath } = prepareManagedInstall(targetVersion);
		const { scriptPath, recordPath } = prepareSelfUpdateCommand(targetVersion);
		const settingRecordPath = join(tempDir, "setting-record.json");
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ selfUpdateCommand: [originalExecPath, scriptPath, settingRecordPath] }),
		);
		vi.stubEnv("PI_SELF_UPDATE_COMMAND", "pi-wrapper upgrade {installSpec} {version}");
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ packageName: "@new-scope/pi", version: targetVersion, note: "Read me" })),
		);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(JSON.parse(readFileSync(recordPath, "utf8")) as string[]).toEqual([
			"upgrade",
			`@new-scope/pi@${targetVersion}`,
			targetVersion,
		]);
		expect(existsSync(npmRecordPath)).toBe(false);
		const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
		expect(stdout).toContain("Read me");
		// Like mise, the command leaves this installation untouched; the pi on PATH reports the new version.
		expect(stdout).toContain(`Updated pi from ${VERSION} to ${targetVersion}`);
		expect(errorSpy).not.toHaveBeenCalled();
		expect(process.exitCode).toBeUndefined();
	});

	it("runs the global selfUpdateCommand setting only when a newer release exists", async () => {
		const targetVersion = getNewerPatchVersion();
		const { scriptPath, recordPath } = prepareSelfUpdateCommand(targetVersion);
		const projectRecordPath = join(tempDir, "project-record.json");
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ selfUpdateCommand: [originalExecPath, scriptPath, "{packageName}"] }),
		);
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(
			join(projectDir, ".pi", "settings.json"),
			JSON.stringify({ selfUpdateCommand: [originalExecPath, scriptPath, projectRecordPath] }),
		);
		vi.stubEnv("PI_SELF_UPDATE_COMMAND", "");
		const fetchMock = vi.fn(async () => Response.json({ version: VERSION }));
		vi.stubGlobal("fetch", fetchMock);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();
		expect(existsSync(recordPath)).toBe(false);
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			`pi is already up to date (v${VERSION})`,
		);

		fetchMock.mockImplementation(async () => Response.json({ version: targetVersion }));
		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();
		expect(JSON.parse(readFileSync(recordPath, "utf8")) as string[]).toEqual([PACKAGE_NAME]);
		expect(process.exitCode).toBeUndefined();
	});

	it("warns when the pi on PATH does not report the new version", async () => {
		const targetVersion = getNewerPatchVersion();
		prepareSelfUpdateCommand(VERSION);
		vi.stubEnv("PI_SELF_UPDATE_COMMAND", "pi-wrapper upgrade");
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ version: targetVersion })),
		);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
		expect(stdout).toContain(
			`Ran pi-wrapper upgrade, but \`pi --version\` reports ${VERSION}, not ${targetVersion}.`,
		);
		expect(stdout).not.toContain("Updated pi from");
		expect(process.exitCode).toBeUndefined();
	});

	it("fails when the configured self-update command fails", async () => {
		prepareSelfUpdateCommand(VERSION, 23);
		vi.stubEnv("PI_SELF_UPDATE_COMMAND", "pi-wrapper upgrade");
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ version: getNewerPatchVersion() })),
		);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(errorSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain(
			"pi-wrapper upgrade exited with code 23",
		);
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).not.toContain("Ran pi-wrapper");
		expect(process.exitCode).toBe(1);
	});

	it("keeps the managed release active when its update fails", async () => {
		const targetVersion = getNewerPatchVersion();
		const { managedRoot } = prepareManagedInstall(targetVersion, 23);
		mkdirSync(join(managedRoot, "releases", "0.0.1"), { recursive: true });
		mockManagedUpdate(targetVersion);
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

		expect(readFileSync(join(managedRoot, "current-version"), "utf8")).toBe(`${VERSION}\n`);
		expect(existsSync(join(managedRoot, "releases", targetVersion))).toBe(false);
		expect(existsSync(join(managedRoot, "releases", "0.0.1"))).toBe(true);
		expect(readdirSync(join(managedRoot, "staging"))).toEqual([]);
		expect(logSpy.mock.calls.map(([message]) => String(message)).join("\n")).not.toContain("Updated pi from");
		expect(errorSpy.mock.calls.map(([message]) => String(message)).join("\n")).toContain("exited with code 23");
		expect(process.exitCode).toBe(1);
	});

	it("keeps npm self-updates non-managed when the managed environment is inherited", async () => {
		const globalPrefix = join(tempDir, "global-prefix");
		const projectPrefix = join(tempDir, "project-prefix");
		const selfPackageDir = join(globalPrefix, "lib", "node_modules", "@earendil-works", "pi-coding-agent");
		const inheritedManagedRoot = join(tempDir, "inherited-managed-install");
		mkdirSync(join(inheritedManagedRoot, "releases"), { recursive: true });
		writeFileSync(
			join(inheritedManagedRoot, "managed-install.json"),
			JSON.stringify({ kind: "pi-managed-install", schemaVersion: 1, layout: "releases-v1" }),
		);
		vi.stubEnv("PI_MANAGED_INSTALL_ROOT", inheritedManagedRoot);
		const fakeNpmPath = join(tempDir, "fake-npm.cjs");
		const recordPath = join(tempDir, "self-update.json");
		mkdirSync(selfPackageDir, { recursive: true });
		mkdirSync(join(projectDir, ".pi"), { recursive: true });
		writeFileSync(
			fakeNpmPath,
			`const fs=require("node:fs"),path=require("node:path"),args=process.argv.slice(2),prefix=args[args.indexOf("--prefix")+1];
if(args.includes("root")) console.log(path.join(prefix,"lib","node_modules"));
else fs.writeFileSync(${JSON.stringify(recordPath)},JSON.stringify(args));
`,
		);
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ npmCommand: [originalExecPath, fakeNpmPath, "--prefix", globalPrefix] }, null, 2),
		);
		writeFileSync(
			join(projectDir, ".pi", "settings.json"),
			JSON.stringify({ npmCommand: [originalExecPath, fakeNpmPath, "--prefix", projectPrefix] }, null, 2),
		);
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		Object.defineProperty(process, "execPath", {
			value: join(selfPackageDir, "dist", "cli.js"),
			configurable: true,
		});
		const fetchMock = vi.fn(async () => Response.json({ version: VERSION }));
		vi.stubGlobal("fetch", fetchMock);

		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self", "--force"])).resolves.toBeUndefined();

			expect(process.exitCode).toBeUndefined();
			expect(errorSpy).not.toHaveBeenCalled();
			expect(fetchMock).toHaveBeenCalledOnce();
			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			const recordedArgs = JSON.parse(readFileSync(recordPath, "utf-8")) as string[];
			expect(recordedArgs).toContain(globalPrefix);
			expect(recordedArgs).toContain(`${PACKAGE_NAME}@${VERSION}`);
			expect(recordedArgs).not.toContain(PACKAGE_NAME);
			expect(recordedArgs).not.toContain(projectPrefix);
			expect(stdout).toContain(`Updated pi from ${VERSION} to ${VERSION}`);
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("uses the current package name when the update check omits packageName", async () => {
		const globalPrefix = join(tempDir, "global-prefix");
		const selfPackageDir = join(globalPrefix, "lib", "node_modules", "@mariozechner", "pi-coding-agent");
		const fakeNpmPath = join(tempDir, "fake-npm.cjs");
		const recordPath = join(tempDir, "self-update.json");
		mkdirSync(selfPackageDir, { recursive: true });
		writeFileSync(
			fakeNpmPath,
			`const fs=require("node:fs"),path=require("node:path"),args=process.argv.slice(2),prefix=args[args.indexOf("--prefix")+1];
if(args.includes("root")) console.log(path.join(prefix,"lib","node_modules"));
else fs.writeFileSync(${JSON.stringify(recordPath)},JSON.stringify(args));
`,
		);
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ npmCommand: [originalExecPath, fakeNpmPath, "--prefix", globalPrefix] }, null, 2),
		);
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		Object.defineProperty(process, "execPath", {
			value: join(selfPackageDir, "dist", "cli.js"),
			configurable: true,
		});
		const targetVersion = getNewerPatchVersion();
		const fetchMock = vi.fn(async () => Response.json({ version: targetVersion }));
		vi.stubGlobal("fetch", fetchMock);

		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(process.exitCode).toBeUndefined();
			expect(errorSpy).not.toHaveBeenCalled();
			expect(fetchMock).toHaveBeenCalledOnce();
			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			const recordedArgs = JSON.parse(readFileSync(recordPath, "utf-8")) as string[];
			expect(recordedArgs).toContain(`${PACKAGE_NAME}@${targetVersion}`);
			expect(recordedArgs).not.toContain(PACKAGE_NAME);
			expect(stdout).toContain(`Updated pi from ${VERSION} to ${targetVersion}`);
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("installs the active package name from the update check during self-update", async () => {
		const globalPrefix = join(tempDir, "global-prefix");
		const selfPackageDir = join(globalPrefix, "lib", "node_modules", "@mariozechner", "pi-coding-agent");
		const fakeNpmPath = join(tempDir, "fake-npm.cjs");
		const recordPath = join(tempDir, "self-update.json");
		mkdirSync(selfPackageDir, { recursive: true });
		writeFileSync(
			fakeNpmPath,
			`const fs=require("node:fs"),path=require("node:path"),args=process.argv.slice(2),prefix=args[args.indexOf("--prefix")+1];
if(args.includes("root")) console.log(path.join(prefix,"lib","node_modules"));
else {
	const records=fs.existsSync(${JSON.stringify(recordPath)})?JSON.parse(fs.readFileSync(${JSON.stringify(recordPath)},"utf-8")):[];
	records.push(args);
	fs.writeFileSync(${JSON.stringify(recordPath)},JSON.stringify(records));
}
`,
		);
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ npmCommand: [originalExecPath, fakeNpmPath, "--prefix", globalPrefix] }, null, 2),
		);
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		Object.defineProperty(process, "execPath", {
			value: join(selfPackageDir, "dist", "cli.js"),
			configurable: true,
		});
		const activePackageName = PACKAGE_NAME === "@new-scope/pi" ? "@newer-scope/pi" : "@new-scope/pi";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ packageName: activePackageName, version: "0.73.0" })),
		);

		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(process.exitCode).toBeUndefined();
			expect(errorSpy).not.toHaveBeenCalled();
			const recordedCalls = JSON.parse(readFileSync(recordPath, "utf-8")) as string[][];
			expect(recordedCalls).toEqual([
				expect.arrayContaining(["uninstall", "-g", PACKAGE_NAME]),
				expect.arrayContaining(["install", "-g", `${activePackageName}@0.73.0`]),
			]);
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it.skipIf(process.platform === "win32")("keeps a Bun shebang in the launcher across a bun self-update", async () => {
		const bunHome = join(tempDir, "bun-home");
		const globalRoot = join(bunHome, "install", "global", "node_modules");
		const selfPackageDir = join(globalRoot, ...PACKAGE_NAME.split("/"));
		const launcherPath = join(selfPackageDir, "dist", "bundle", "cli.js");
		const cachedLauncherPath = join(tempDir, "bun-cache-cli.js");
		const fakeBinDir = join(tempDir, "bin");
		const recordPath = join(tempDir, "bun-record.json");
		mkdirSync(join(selfPackageDir, "dist", "bundle"), { recursive: true });
		mkdirSync(fakeBinDir, { recursive: true });
		writeFileSync(
			join(selfPackageDir, "package.json"),
			JSON.stringify({ name: PACKAGE_NAME, version: VERSION, bin: { pi: "dist/bundle/cli.js" } }),
		);
		writeFileSync(launcherPath, "#!/usr/bin/env bun\nold();\n");
		chmodSync(launcherPath, 0o755);
		// The fake reinstall hardlinks the launcher from a cache file, as bun does on Linux.
		const fakeBunPath = join(fakeBinDir, "bun");
		writeFileSync(
			fakeBunPath,
			`#!/bin/sh
if [ "$1" = "pm" ]; then printf '%s\\n' '${join(bunHome, "bin")}'; exit 0; fi
printf '%s' "$*" > '${recordPath}'
printf '#!/usr/bin/env node\\nnew();\\n' > '${cachedLauncherPath}'
chmod 755 '${cachedLauncherPath}'
rm -f '${launcherPath}'
ln '${cachedLauncherPath}' '${launcherPath}'
`,
		);
		chmodSync(fakeBunPath, 0o755);
		process.env.PATH = `${fakeBinDir}${delimiter}${process.env.PATH ?? ""}`;
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		Object.defineProperty(process, "execPath", { value: join(selfPackageDir, "node"), configurable: true });
		const targetVersion = getNewerPatchVersion();
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ version: targetVersion })),
		);

		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(process.exitCode).toBeUndefined();
			expect(errorSpy).not.toHaveBeenCalled();
			expect(readFileSync(recordPath, "utf-8")).toContain(`install -g`);
			expect(readFileSync(launcherPath, "utf-8")).toBe("#!/usr/bin/env bun\nnew();\n");
			expect(statSync(launcherPath).mode & 0o777).toBe(0o755);
			expect(readFileSync(cachedLauncherPath, "utf-8")).toBe("#!/usr/bin/env node\nnew();\n");
			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).toContain(`Kept #!/usr/bin/env bun in ${launcherPath}`);
			expect(stdout).toContain(`Updated pi from ${VERSION} to ${targetVersion}`);
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("prints a pnpm metadata hint when self-update fails", async () => {
		const globalRoot = join(tempDir, "pnpm", "global", "v11");
		const selfPackageDir = join(globalRoot, "node_modules", "@earendil-works", "pi-coding-agent");
		const fakeBinDir = join(tempDir, "bin");
		const fakePnpmPath = join(fakeBinDir, process.platform === "win32" ? "pnpm.cmd" : "pnpm");
		mkdirSync(selfPackageDir, { recursive: true });
		mkdirSync(fakeBinDir, { recursive: true });
		writeFileSync(join(selfPackageDir, "package.json"), JSON.stringify({ name: PACKAGE_NAME, version: VERSION }));
		const fakePnpmScript =
			process.platform === "win32"
				? `@echo off\r\nif "%1"=="root" if "%2"=="-g" (echo ${globalRoot} & exit /b 0)\r\nexit /b 23\r\n`
				: `#!/bin/sh\nif [ "$1" = "root" ] && [ "$2" = "-g" ]; then\n\tprintf '%s\\n' '${globalRoot.replaceAll("'", "'\\''")}'\n\texit 0\nfi\nexit 23\n`;
		writeFileSync(fakePnpmPath, fakePnpmScript);
		chmodSync(fakePnpmPath, 0o755);
		process.env.PATH = `${fakeBinDir}${process.env.PATH ? `${delimiter}${process.env.PATH}` : ""}`;
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		Object.defineProperty(process, "execPath", {
			value: join(tempDir, "pnpm", "bin", "node"),
			configurable: true,
		});
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ version: getNewerPatchVersion() })),
		);

		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(process.exitCode).toBe(1);
			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).not.toContain("Updated pi");
			expect(stderr).toContain("exited with code 23");
			expect(stderr).toContain("If pnpm reports missing package versions");
			expect(stderr).toContain("Run `pnpm store prune` and retry `pi update --self`.");
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("fails self-update when renamed npm package installation fails", async () => {
		const globalPrefix = join(tempDir, "global-prefix");
		const selfPackageDir = join(globalPrefix, "lib", "node_modules", "@mariozechner", "pi-coding-agent");
		const fakeNpmPath = join(tempDir, "fake-npm-fail.cjs");
		const recordPath = join(tempDir, "self-update-fail.json");
		mkdirSync(selfPackageDir, { recursive: true });
		writeFileSync(
			fakeNpmPath,
			`const fs=require("node:fs"),path=require("node:path"),args=process.argv.slice(2),prefix=args[args.indexOf("--prefix")+1];
if(args.includes("root")) {
	console.log(path.join(prefix,"lib","node_modules"));
	process.exit(0);
}
const records=fs.existsSync(${JSON.stringify(recordPath)})?JSON.parse(fs.readFileSync(${JSON.stringify(recordPath)},"utf-8")):[];
records.push(args);
fs.writeFileSync(${JSON.stringify(recordPath)},JSON.stringify(records));
if(args.includes("install")) process.exit(23);
`,
		);
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ npmCommand: [originalExecPath, fakeNpmPath, "--prefix", globalPrefix] }, null, 2),
		);
		process.env.PI_PACKAGE_DIR = selfPackageDir;
		Object.defineProperty(process, "execPath", {
			value: join(selfPackageDir, "dist", "cli.js"),
			configurable: true,
		});
		const activePackageName = PACKAGE_NAME === "@new-scope/pi" ? "@newer-scope/pi" : "@new-scope/pi";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ packageName: activePackageName, version: "0.73.0" })),
		);

		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		try {
			await expect(runPackageCommandDirectly(["update", "--self"])).resolves.toBeUndefined();

			expect(process.exitCode).toBe(1);
			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stdout).not.toContain(`Updated pi`);
			expect(stderr).toContain("exited with code 23");
			const recordedCalls = JSON.parse(readFileSync(recordPath, "utf-8")) as string[][];
			expect(recordedCalls).toEqual([
				expect.arrayContaining(["uninstall", "-g", PACKAGE_NAME]),
				expect.arrayContaining(["install", "-g", `${activePackageName}@0.73.0`]),
			]);
		} finally {
			logSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("suggests the configured source when update input omits the npm prefix", async () => {
		const settingsPath = join(agentDir, "settings.json");
		writeFileSync(settingsPath, JSON.stringify({ packages: ["npm:pi-formatter"] }, null, 2));

		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

		try {
			await expect(main(["update", "pi-formatter"])).resolves.toBeUndefined();

			const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
			const stdout = logSpy.mock.calls.map(([message]) => String(message)).join("\n");
			expect(stderr).toContain("Did you mean npm:pi-formatter?");
			expect(stdout).not.toContain("Updated pi-formatter");
			expect(process.exitCode).toBe(1);

			const settings = JSON.parse(readFileSync(settingsPath, "utf-8")) as { packages?: string[] };
			expect(settings.packages).toContain("npm:pi-formatter");
		} finally {
			errorSpy.mockRestore();
			logSpy.mockRestore();
		}
	});
});
