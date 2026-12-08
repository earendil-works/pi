// An SSH host's route for a key Pi made: the server machine's ssh configuration decides how the host is reached (its
// name, port, user, jump host or proxy command), but its `IdentityFile` and `CertificateFile` lines would add the
// server user's own credentials to the ones offered, and ssh has no way to take them back on its command line. So the
// route is read once from the configuration (`ssh -G`) and written to a configuration file of its own, holding only
// those routing options, which the connection uses instead (`-F`): the host gets Pi's key and nothing else.

import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { SshAddress } from "./contract.ts";

/** The routing options taken from the configuration, as `ssh -G` prints them, and as a configuration names them. */
const ROUTING: ReadonlyMap<string, string> = new Map([
	["hostname", "HostName"],
	["port", "Port"],
	["user", "User"],
	["proxyjump", "ProxyJump"],
	["proxycommand", "ProxyCommand"],
]);

/**
 * Writes `file`, a configuration with only `address`'s route as the server machine's ssh configuration gives it
 * (`userConfig` instead of ssh's own files, for tests).
 */
export async function writeRoute(file: string, address: SshAddress, userConfig?: string): Promise<void> {
	const args = [
		"-G",
		...(userConfig === undefined ? [] : ["-F", userConfig]),
		...(address.user === undefined ? [] : ["-l", address.user]),
		...(address.port === undefined ? [] : ["-p", String(address.port)]),
		"--",
		address.host,
	];
	const printed = await new Promise<string>((resolve, reject) => {
		execFile("ssh", args, (error, stdout, stderr) =>
			error === null ? resolve(stdout) : reject(new Error(`ssh: no route to ${address.host}: ${stderr.trim()}`)),
		);
	});
	const lines = [`Host ${address.host}`];
	for (const line of printed.split("\n")) {
		const space = line.indexOf(" ");
		const option = ROUTING.get(line.slice(0, space));
		const value = line.slice(space + 1).trim();
		if (option !== undefined && value !== "" && value !== "none") lines.push(`  ${option} ${value}`);
	}
	await mkdir(dirname(file), { recursive: true, mode: 0o700 });
	await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o600 });
}
