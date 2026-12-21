// This device's agent through the daemon's command line (`agent-cli.ts`), on a stand-in daemon (`pi-env-stand-in.ts`):
// `status` is read and checked; an enrolling install hands the code on stdin only, with the gateway, the name and the
// Pi's `managedBy`, and answers its notes; an upgrade is `install` alone; each way to uninstall passes its flags; a
// command that fails rejects with pi-env's own words; an answer that isn't JSON of the expected shape is a problem;
// `--version` gives the version alone.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PluginError } from "@earendil-works/pi-roam/v1";
import { agentCli } from "../agent-cli.ts";
import { daemonOf, NOT_ENROLLED, type PiEnvStandIn, piEnvStandIn } from "./pi-env-stand-in.ts";

const SKIP = process.platform === "win32" ? "the stand-in daemon is a POSIX script" : false;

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
		const status = await agentCli(daemonOf(standIn)).status(context);
		assert.equal(status.enrolled, false);
		assert.equal(status.serverId, null);
	});

	it("enrolls with the code on stdin only, the gateway, the name and the Pi's managedBy, answering the notes", async () => {
		const cli = agentCli(daemonOf(standIn));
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

	it("upgrades with install alone", async () => {
		await agentCli(daemonOf(standIn)).upgrade(context);
		assert.deepEqual(
			(await standIn.calls()).map((call) => call.args),
			[["install"]],
		);
	});

	it("passes each way to uninstall's flags", async () => {
		const cli = agentCli(daemonOf(standIn));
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
		await assert.rejects(agentCli(daemonOf(standIn)).uninstall("unregister", context), (error: unknown) => {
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
		await assert.rejects(agentCli(daemonOf(standIn)).status(context), /deviceFailed: unexpected answer/);
	});

	it("reads its version", async () => {
		assert.equal(await agentCli(daemonOf(standIn)).version(context), "1.9.0");
	});
});
