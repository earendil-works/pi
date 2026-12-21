// This device's agent through the daemon's command line (`agent-cli.ts`), on a stand-in daemon (`pi-env-stand-in.ts`):
// `status` is read and checked, a relay report of another enrollment left out; an enrolling install hands the code on
// stdin only, with the gateway, the name and the server's manager (an app's with its service label), and answers its
// notes; a hand-over is an install naming the manager with `--take-over` and no code; an upgrade is `install` alone;
// each way to uninstall passes its flags; a command that fails rejects with pi-env's own words; an answer that isn't
// JSON of the expected shape is a problem; `--version` gives the version alone.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PluginError } from "@earendil-works/pi-roam/v1";
import { agentCli, type DeviceManager } from "../agent-cli.ts";
import { daemonOf, NOT_ENROLLED, type PiEnvStandIn, piEnvStandIn } from "./pi-env-stand-in.ts";

const SKIP = process.platform === "win32" ? "the stand-in daemon is a POSIX script" : false;

const COMMAND: DeviceManager = { kind: "command" };
const APP: DeviceManager = { kind: "app", app: "com.earendil.pi-roam.dev", name: "Pi Roam Dev" };

let standIn: PiEnvStandIn;

beforeEach(async () => {
	standIn = await piEnvStandIn({
		status: NOT_ENROLLED,
		version: "1.9.0",
		notes: ["Run `loginctl enable-linger` so the agent keeps running after you log out."],
		unregisterFails: false,
		enrollAs: { serverId: "00000000-0000-4000-8000-000000000001", organizationId: "org-1", principalId: "p-1" },
	});
});

afterEach(() => standIn.close());

describe("the agent's command line", { skip: SKIP }, () => {
	it("reads the status", async () => {
		const status = await agentCli(daemonOf(standIn), COMMAND).status(context);
		assert.equal(status.enrolled, false);
		assert.equal(status.serverId, null);
	});

	it("leaves out a relay report of another enrollment than the current one", async () => {
		const enrolled = { ...NOT_ENROLLED, enrolled: true, serverId: "00000000-0000-4000-8000-000000000002" };
		const report = { relay: "revoked", pid: 1, updatedAt: "2026-12-18T10:00:00Z" };
		for (const [serverId, kept] of [
			["00000000-0000-4000-8000-000000000001", null],
			["00000000-0000-4000-8000-000000000002", "revoked"],
		] as const) {
			await standIn.set({ ...(await standIn.state()), status: { ...enrolled, relay: { ...report, serverId } } });
			const status = await agentCli(daemonOf(standIn), COMMAND).status(context);
			assert.equal(status.relay?.relay ?? null, kept, serverId);
		}
	});

	it("enrolls with the code on stdin only, the gateway, the name and the Pi's managedBy, answering the notes", async () => {
		const cli = agentCli(daemonOf(standIn), COMMAND);
		const installed = await cli.enroll(
			{ code: "code-7", gateway: "https://radius.example", name: "studio" },
			context,
		);
		assert.deepEqual(installed.notes, (await standIn.state()).notes);
		const [call] = await standIn.calls();
		assert.deepEqual(call, {
			args: [
				"install",
				"--code-stdin",
				"--gateway",
				"https://radius.example",
				"--managed-by",
				"pi-roam",
				"--name",
				"studio",
			],
			stdin: "code-7",
		});
		const status = await cli.status(context);
		assert.equal(status.managedBy, "pi-roam");
		assert.equal(status.serverId, "00000000-0000-4000-8000-000000000001");
	});

	it("names an app's server's manager and service label to an enrollment and a take-over, the latter with --take-over and no code", async () => {
		const cli = agentCli(daemonOf(standIn), APP);
		await cli.enroll({ code: "code-7", gateway: "https://radius.example", name: "studio" }, context);
		await cli.manage(context);
		const managed = [
			"--managed-by",
			"app:com.earendil.pi-roam.dev",
			"--service-name",
			"com.earendil.pi-roam.dev.pi-env-agent",
		];
		assert.deepEqual(await standIn.calls(), [
			{
				args: ["install", "--code-stdin", "--gateway", "https://radius.example", ...managed, "--name", "studio"],
				stdin: "code-7",
			},
			{ args: ["install", ...managed, "--take-over"], stdin: "" },
		]);
	});

	it("upgrades with install alone", async () => {
		await agentCli(daemonOf(standIn), COMMAND).upgrade(context);
		assert.deepEqual(
			(await standIn.calls()).map((call) => call.args),
			[["install"]],
		);
	});

	it("passes each way to uninstall's flags", async () => {
		const cli = agentCli(daemonOf(standIn), COMMAND);
		await cli.uninstall("unregister", context);
		await cli.uninstall("tryUnregister", context);
		await cli.uninstall("keep", context);
		assert.deepEqual(
			(await standIn.calls()).map((call) => call.args),
			[["uninstall"], ["uninstall", "--force"], ["uninstall", "--keep-registration", "--force"]],
		);
	});

	it("rejects a failed command with pi-env's own words", async () => {
		await standIn.set({ ...(await standIn.state()), unregisterFails: true });
		await assert.rejects(agentCli(daemonOf(standIn), COMMAND).uninstall("unregister", context), (error: unknown) => {
			assert.ok(error instanceof PluginError);
			assert.match(error.message, /deviceFailed: pi-env uninstall ended \(1\): .*could not unregister/);
			return true;
		});
	});

	it("refuses an answer of another shape", async () => {
		await standIn.set({
			...(await standIn.state()),
			status: { ...NOT_ENROLLED, enrolled: "yes" as unknown as boolean },
		});
		await assert.rejects(agentCli(daemonOf(standIn), COMMAND).status(context), /deviceFailed: unexpected answer/);
	});

	it("reads its version", async () => {
		assert.equal(await agentCli(daemonOf(standIn), COMMAND).version(context), "1.9.0");
	});
});
