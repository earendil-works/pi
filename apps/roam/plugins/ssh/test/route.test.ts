// An SSH host's route (`route.ts`): the server user's configuration names the host (its host name, port, user) and
// nothing else applies, so ssh (`ssh -G`) offers Pi's key alone even when that configuration names the server user's
// own keys; a host it reaches only through a jump host or a proxy command is refused for every sign-in but the owner's
// own setup; and a password host's route turns every sign-in method off, so a worker's connection without the server's
// master fails instead of trying the server user's keys or agent.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { sshArguments } from "@earendil-works/pi-env";
import { isChordError } from "@earendil-works/pi-roam/v1";
import { writeRoute } from "../route.ts";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-route-"));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

/** A configuration of the server user's, naming host `box` with `lines`. */
async function userConfig(lines: readonly string[]): Promise<string> {
	const file = join(dir, "config");
	await writeFile(file, ["Host box", ...lines.map((line) => `  ${line}`), ""].join("\n"));
	return file;
}

/** The options ssh takes with `args` (`ssh -G`), each with its values. */
function effective(args: readonly string[]): Map<string, string[]> {
	const options = new Map<string, string[]>();
	for (const line of execFileSync("ssh", ["-G", ...args], { encoding: "utf8" }).split("\n")) {
		const [option, ...value] = line.split(" ");
		if (option !== undefined && option !== "") options.set(option, [...(options.get(option) ?? []), value.join(" ")]);
	}
	return options;
}

describe("a host's route", () => {
	it("keeps the configuration's host name, port and user, and none of its credentials (ssh -G)", async () => {
		const config = await userConfig([
			"HostName box.internal",
			"Port 2200",
			"IdentityFile ~/.ssh/server_user_key",
			"CertificateFile ~/.ssh/server_user_cert",
		]);
		const route = join(dir, "route");
		await writeRoute(route, { host: "box", user: "anna" }, "key", config);
		assert.doesNotMatch(
			await readFile(route, "utf8"),
			/Identity|Certificate/,
			"offering Pi's key alone: no credentials",
		);
		const options = effective(
			sshArguments({
				host: "box",
				user: "anna",
				configFile: route,
				knownHostsFile: join(dir, "known_hosts"),
				hostKeyAlias: "pi-roam-ssh-box",
				identityFile: join(dir, "box.pub"),
				identityAgent: join(dir, "agent.sock"),
			}),
		);
		assert.deepEqual(
			{
				hostname: options.get("hostname"),
				port: options.get("port"),
				identityfile: options.get("identityfile"),
				certificatefile: options.get("certificatefile"),
			},
			{
				hostname: ["box.internal"],
				port: ["2200"],
				identityfile: [join(dir, "box.pub")],
				certificatefile: undefined,
			},
			"routed as configured, offering Pi's key alone",
		);
	});

	it("refuses a host the configuration reaches through a jump host or a proxy command", async () => {
		for (const through of ["ProxyJump jump.example", "ProxyCommand nc %h %p"]) {
			const config = await userConfig(["HostName box.internal", through]);
			const refused = await writeRoute(join(dir, "route"), { host: "box" }, "key", config).then(
				() => "written",
				(error: unknown) =>
					isChordError(error) ? (error.details as { message?: { key?: string } }).message?.key : String(error),
			);
			assert.equal(refused, "needsJump", `refused through ${through.split(" ")[0]}`);
		}
	});

	it("turns every sign-in off for a password host: without the master, a connection fails (ssh -G)", async () => {
		const config = await userConfig(["HostName box.internal"]);
		const route = join(dir, "route");
		await writeRoute(route, { host: "box" }, "password", config);
		const options = effective(
			sshArguments({
				host: "box",
				configFile: route,
				knownHostsFile: join(dir, "known_hosts"),
				hostKeyAlias: "pi-roam-ssh-box",
				controlPath: join(dir, "m"),
			}),
		);
		assert.deepEqual(
			{
				pubkeyauthentication: options.get("pubkeyauthentication"),
				passwordauthentication: options.get("passwordauthentication"),
				kbdinteractiveauthentication: options.get("kbdinteractiveauthentication"),
				identityagent: options.get("identityagent"),
				controlmaster: options.get("controlmaster"),
			},
			{
				pubkeyauthentication: ["false"],
				passwordauthentication: ["no"],
				kbdinteractiveauthentication: ["no"],
				identityagent: ["none"],
				controlmaster: ["false"],
			},
			"a worker's connection signs in with nothing of its own",
		);
	});
});
