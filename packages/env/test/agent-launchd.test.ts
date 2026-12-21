// A real LaunchAgent install and uninstall of `pi-env agent` on macOS, against the fake Radius, and handing its service
// to an app and back. It loads jobs into the user's launchd domain, so it runs only when PI_ENV_TEST_LAUNCHD=1; HOME
// points at a temporary directory, so nothing of the real LaunchAgents changes.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { daemon } from "./daemon.ts";
import { FakeRelay } from "./fixtures/agent-relay.ts";

const label = `dev.pi.env.test-${process.pid}`;
const appLabel = `dev.pi.env.test-app-${process.pid}`;
const home = mkdtempSync(join(tmpdir(), "pi-env-launchd-"));
const state = join(home, "state");
const uid = process.getuid?.() ?? 0;

afterAll(() => {
	for (const job of [label, appLabel]) {
		for (const domain of [`gui/${uid}`, `user/${uid}`]) {
			try {
				execFileSync("launchctl", ["bootout", `${domain}/${job}`], { stdio: "ignore" });
			} catch {}
		}
	}
	rmSync(home, { recursive: true, force: true });
});

/** `launchctl print` of a job, `undefined` when not loaded. */
function job(name: string): string | undefined {
	try {
		return execFileSync("launchctl", ["print", `gui/${uid}/${name}`], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		});
	} catch {
		return undefined;
	}
}

async function until<T>(check: () => T | undefined | false, what: string, timeoutMs = 15_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = check();
		if (value) return value;
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await new Promise((resume) => setTimeout(resume, 100));
	}
}

/**
 * A stand-in for an app's service: the bundle plist's keys, running the agent directly. `ThrottleInterval` 1 s:
 * `kickstart` waits until the interval (10 s by default) since the job's last start has passed.
 */
function loadAppService(manager: string, agentState: string): string {
	const plist = join(home, "app", `${appLabel}.plist`);
	mkdirSync(join(home, "app"), { recursive: true });
	const strings = (values: string[]) => values.map((value) => `<string>${value}</string>`).join("");
	writeFileSync(
		plist,
		`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${appLabel}</string>
<key>ProgramArguments</key><array>${strings([daemon, "agent", "--state", agentState, "--managed-by", manager])}</array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ProcessType</key><string>Background</string>
<key>ThrottleInterval</key><integer>1</integer>
</dict></plist>
`,
	);
	execFileSync("launchctl", ["bootstrap", `gui/${uid}`, plist]);
	return plist;
}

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

		it("hands the service to an app and takes it back", async () => {
			const relay = await new FakeRelay().start();
			const manager = "app:dev.pi.env.test";
			const plist = join(home, "Library", "LaunchAgents", `${label}.plist`);
			try {
				let connected = relay.waitForHost();
				const own = await cli(
					[
						"install",
						"--gateway",
						relay.url,
						"--code-stdin",
						"--state",
						state,
						"--service-name",
						label,
						"--managed-by",
						"pi-roam",
					],
					relay.code(),
				);
				expect(own.code, own.stderr).toBe(0);
				await connected;
				// Loaded while another manager runs the agent: it ends with 0 and stays stopped.
				const appPlist = loadAppService(manager, state);
				await until(() => job(appLabel)?.includes("last exit code = 0"), "the app's job to stop");
				expect(job(appLabel)).not.toContain("state = running");
				connected = relay.waitForHost();
				const taken = await cli([
					"install",
					"--state",
					state,
					"--managed-by",
					manager,
					"--take-over",
					"--service-name",
					appLabel,
				]);
				expect(taken.code, taken.stderr).toBe(0);
				expect(lastJson(taken.stdout)).toMatchObject({ service: "app", changed: true, notes: [] });
				expect(existsSync(plist)).toBe(false);
				expect(job(label)).toBeUndefined();
				await connected;
				const status = lastJson((await cli(["status", "--state", state])).stdout);
				expect(status).toMatchObject({
					managedBy: manager,
					service: { kind: "app", name: appLabel, state: "running" },
				});
				connected = relay.waitForHost();
				const back = await cli([
					"install",
					"--state",
					state,
					"--managed-by",
					"pi-roam",
					"--take-over",
					"--service-name",
					label,
				]);
				expect(back.code, back.stderr).toBe(0);
				expect(lastJson(back.stdout)).toMatchObject({ service: "launchd", changed: true });
				await connected;
				expect(job(appLabel)).toContain("last exit code = 0");
				expect(job(appLabel)).not.toContain("state = running");
				expect(existsSync(appPlist)).toBe(true);
				expect(job(label)).toContain("state = running");
				const uninstalled = await cli(["uninstall", "--state", state]);
				expect(uninstalled.code, uninstalled.stderr).toBe(0);
				expect(job(label)).toBeUndefined();
				expect(job(appLabel)).toBeDefined();
			} finally {
				relay.close();
			}
		}, 60_000);
	},
);
