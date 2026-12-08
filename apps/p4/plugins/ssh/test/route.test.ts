// An SSH host's route for a key Pi made (`route.ts`): the server machine's configuration routes the host (its name,
// port, jump host), but its identity and certificate files stay out, so ssh (`ssh -G`) offers Pi's key alone, even
// when that configuration names the server user's own keys.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import "@earendil-works/p4/v1";
import { sshArguments } from "@earendil-works/pi-env";
import { writeRoute } from "../route.ts";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-ssh-route-"));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

describe("a host's route", () => {
	it("keeps the configuration's routing and none of its credentials (ssh -G)", async () => {
		const userConfig = join(dir, "config");
		await writeFile(
			userConfig,
			[
				"Host box",
				"  HostName box.internal",
				"  Port 2200",
				"  ProxyJump jump.example",
				"  IdentityFile ~/.ssh/server_user_key",
				"  CertificateFile ~/.ssh/server_user_cert",
				"",
			].join("\n"),
		);
		const route = join(dir, "route");
		await writeRoute(route, { host: "box", user: "anna", key: { kind: "managed" } }, userConfig);
		assert.doesNotMatch(
			await readFile(route, "utf8"),
			/Identity|Certificate/,
			"offering Pi's key alone: no credentials",
		);
		const args = sshArguments({
			host: "box",
			user: "anna",
			configFile: route,
			knownHostsFile: join(dir, "known_hosts"),
			hostKeyAlias: "p4-ssh-box",
			identityFile: join(dir, "box.pub"),
			identityAgent: join(dir, "agent.sock"),
		});
		// `-G` prints the options ssh would use and connects nowhere.
		const effective = new Map<string, string[]>();
		for (const line of execFileSync("ssh", ["-G", ...args], { encoding: "utf8" }).split("\n")) {
			const [option, ...value] = line.split(" ");
			if (option !== undefined && option !== "")
				effective.set(option, [...(effective.get(option) ?? []), value.join(" ")]);
		}
		assert.deepEqual(
			{
				hostname: effective.get("hostname"),
				port: effective.get("port"),
				proxyjump: effective.get("proxyjump"),
				identityfile: effective.get("identityfile"),
				certificatefile: effective.get("certificatefile"),
			},
			{
				hostname: ["box.internal"],
				port: ["2200"],
				proxyjump: ["jump.example"],
				identityfile: [join(dir, "box.pub")],
				certificatefile: undefined,
			},
			"routed as configured, offering Pi's key alone",
		);
	});
});
