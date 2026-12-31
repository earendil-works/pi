// A real LaunchAgent install and uninstall of `pi-env agent` on macOS, against the fake Radius. It loads a job with a
// label of its own into the user's launchd domain, so it runs only when PI_ENV_TEST_LAUNCHD=1; HOME points at a
// temporary directory, so the plist lands there and nothing of the real LaunchAgents changes.

import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { daemon } from "./daemon.ts";
import { FakeRelay } from "./fixtures/agent-relay.ts";

const label = `dev.pi.env.test-${process.pid}`;
const home = mkdtempSync(join(tmpdir(), "pi-env-launchd-"));
const state = join(home, "state");
const uid = process.getuid?.() ?? 0;

afterAll(() => {
	for (const domain of [`gui/${uid}`, `user/${uid}`]) {
		try {
			execFileSync("launchctl", ["bootout", `${domain}/${label}`], { stdio: "ignore" });
		} catch {}
	}
	rmSync(home, { recursive: true, force: true });
});

function cli(args: string[], input = ""): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((done) => {
		const child = spawn(daemon, args, { env: { ...process.env, HOME: home } });
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.on("close", (code) => done({ code: code ?? -1, stdout, stderr }));
		child.stdin.end(input);
	});
}

function lastJson(stdout: string): Record<string, unknown> {
	const lines = stdout.trim().split("\n");
	return JSON.parse(lines[lines.length - 1] as string) as Record<string, unknown>;
}

/** A stand-in for the Pi Roam app in the test's `~/Applications`, which notes that it ran and execs the agent as the app does. */
function addApp(): string {
	const contents = join(home, "Applications", "Pi Roam.app", "Contents");
	mkdirSync(join(contents, "MacOS"), { recursive: true });
	writeFileSync(
		join(contents, "Info.plist"),
		'<plist version="1.0"><dict><key>PiEnvAgent</key><true/></dict></plist>',
	);
	const executable = join(contents, "MacOS", "Pi Roam");
	writeFileSync(
		executable,
		`#!/bin/sh\n[ "$1" = --pi-env-agent ] || exit 1\nshift\necho $$ > '${join(home, "app-pid")}'\nexec "$@"\n`,
	);
	chmodSync(executable, 0o755);
	return executable;
}

/** The domain the test's job is loaded in: the GUI one, else the user's (over SSH), as `install` picks it. */
function domain(): string {
	try {
		execFileSync("launchctl", ["print", `gui/${uid}/${label}`], { stdio: "ignore" });
		return `gui/${uid}`;
	} catch {
		return `user/${uid}`;
	}
}

/** What launchd runs the test's job as: `daemon` without a ProcessType, `interactive` with the agent's. */
function spawnType(): string | undefined {
	const job = execFileSync("launchctl", ["print", `${domain()}/${label}`], { encoding: "utf8" });
	return /spawn type = (\w+)/.exec(job)?.[1];
}

describe.runIf(process.platform === "darwin" && process.env.PI_ENV_TEST_LAUNCHD === "1")(
	"pi-env install (launchd)",
	() => {
		it("installs a LaunchAgent that connects, and uninstalls it", async () => {
			const relay = await new FakeRelay().start();
			try {
				const connected = relay.waitForHost();
				const installed = await cli(
					["install", "--gateway", relay.url, "--code-stdin", "--state", state, "--service-name", label],
					relay.code(),
				);
				expect(installed.code, installed.stderr).toBe(0);
				expect(lastJson(installed.stdout)).toMatchObject({ server_id: relay.serverId, service: "launchd" });
				const plist = join(home, "Library", "LaunchAgents", `${label}.plist`);
				expect(existsSync(plist)).toBe(true);
				const host = await connected;
				const status = lastJson((await cli(["status", "--state", state])).stdout);
				expect(status.service).toEqual({ kind: "launchd", name: label, state: "running" });
				const uninstalled = await cli(["uninstall", "--state", state]);
				expect(uninstalled.code, uninstalled.stderr).toBe(0);
				expect((await host.closed).code).toBeGreaterThan(0);
				expect(existsSync(plist)).toBe(false);
				expect(existsSync(state)).toBe(false);
				expect(() => execFileSync("launchctl", ["print", `gui/${uid}/${label}`], { stdio: "ignore" })).toThrow();
			} finally {
				relay.close();
			}
		}, 60_000);

		it("an update rewrites a LaunchAgent from before ProcessType, and launchd runs the new one", async () => {
			const relay = await new FakeRelay().start();
			try {
				const connected = relay.waitForHost();
				const installed = await cli(
					["install", "--gateway", relay.url, "--code-stdin", "--state", state, "--service-name", label],
					relay.code(),
				);
				expect(installed.code, installed.stderr).toBe(0);
				const old = await connected;
				// As an older pi-env left it: the job loaded without the key, its version in agent.json.
				const plist = join(home, "Library", "LaunchAgents", `${label}.plist`);
				const wanted = readFileSync(plist, "utf8");
				const reconnected = relay.waitForHost();
				const loaded = domain();
				execFileSync("launchctl", ["bootout", `${loaded}/${label}`]);
				await old.closed;
				execFileSync("plutil", ["-remove", "ProcessType", plist]);
				await vi.waitFor(() => execFileSync("launchctl", ["bootstrap", loaded, plist], { stdio: "ignore" }), {
					timeout: 10_000,
					interval: 250,
				});
				await reconnected;
				expect(spawnType()).toBe("daemon");
				const config = join(state, "agent.json");
				writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), version: "0.0.1" }));

				const updated = relay.waitForHost();
				const again = await cli(["install", "--state", state, "--service-name", label]);
				expect(again.code, again.stderr).toBe(0);
				expect(lastJson(again.stdout)).toMatchObject({ changed: true, binary: "replaced" });
				await updated;
				expect(readFileSync(plist, "utf8")).toBe(wanted);
				expect(spawnType()).toBe("interactive");
				expect((await cli(["uninstall", "--state", state])).code).toBe(0);
			} finally {
				relay.close();
			}
		}, 60_000);

		it("starts the agent through the Pi Roam app", async () => {
			const app = addApp();
			const relay = await new FakeRelay().start();
			try {
				const connected = relay.waitForHost();
				const installed = await cli(
					["install", "--gateway", relay.url, "--code-stdin", "--state", state, "--service-name", label],
					relay.code(),
				);
				expect(installed.code, installed.stderr).toBe(0);
				await connected;
				const plist = join(home, "Library", "LaunchAgents", `${label}.plist`);
				const command = execFileSync("plutil", ["-extract", "ProgramArguments", "json", "-o", "-", plist], {
					encoding: "utf8",
				});
				expect(JSON.parse(command)).toEqual([
					app,
					"--pi-env-agent",
					join(state, "bin", "pi-env"),
					"agent",
					"--state",
					state,
				]);
				const status = lastJson((await cli(["status", "--state", state])).stdout);
				expect(status).toMatchObject({
					service: { kind: "launchd", name: label, state: "running" },
					relay: { relay: "connected", pid: Number(readFileSync(join(home, "app-pid"), "utf8")) },
				});
				const uninstalled = await cli(["uninstall", "--state", state]);
				expect(uninstalled.code, uninstalled.stderr).toBe(0);
				expect(existsSync(plist)).toBe(false);
			} finally {
				relay.close();
			}
		}, 60_000);
	},
);
