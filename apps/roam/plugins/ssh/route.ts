// An SSH host's route, for every sign-in but this machine's own SSH setup (an owner's).
// Only the host name, port and user of the server user's ssh configuration apply (read once with `ssh -G`, written to
// a configuration file of the route's own that every connection uses with `-F`): its key and certificate lines would
// offer the server user's credentials, its jump hosts and proxy commands would send the connection and a password
// prompt through the owner's machines, and its `Include` and `Match` blocks could add either. A host reached only
// through a jump host or proxy command is refused: only an owner's own setup may go that way. A password host's file
// turns every sign-in method off: its connections run over the server's master connection, and without one they fail
// rather than try the server user's keys or agent.

import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { invalid } from "@earendil-works/pi-roam/v1";
import type { SshAddress } from "./contract.ts";
import { messages } from "./messages.ts";

/** Where ssh goes for an address by the server user's configuration. */
export type Route = {
	readonly hostname: string;
	readonly port: number;
	readonly user: string | undefined;
	/** Whether the configuration goes through a jump host or a proxy command. */
	readonly proxy: boolean;
};

/** `address`'s route by the server user's configuration (`userConfig` instead of ssh's own files, for tests). */
export async function routeOf(address: SshAddress, userConfig?: string): Promise<Route> {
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
	const option = (name: string) => {
		const line = printed.split("\n").find((one) => one.startsWith(`${name} `));
		return line?.slice(name.length + 1).trim();
	};
	const through = (value: string | undefined) => value !== undefined && value !== "" && value !== "none";
	return {
		hostname: option("hostname") ?? address.host,
		port: Number(option("port") ?? address.port ?? 22),
		user: option("user"),
		proxy: through(option("proxyjump")) || through(option("proxycommand")),
	};
}

/** How a host signs in: by a key (Pi's agent offers it), or by a password (over the server's master only). */
export type RouteAuth = "key" | "password";

/** The sign-in methods off: a password host's connections run over the master, or fail. */
const NO_SIGN_IN = [
	"PubkeyAuthentication no",
	"PasswordAuthentication no",
	"KbdInteractiveAuthentication no",
	"GSSAPIAuthentication no",
	"HostbasedAuthentication no",
	"IdentityAgent none",
];

/**
 * Writes `file`, a configuration with only `address`'s route (`userConfig` instead of ssh's own files, for tests);
 * refuses a host reached through a jump host or a proxy command.
 */
export async function writeRoute(
	file: string,
	address: SshAddress,
	auth: RouteAuth,
	userConfig?: string,
): Promise<void> {
	const route = await routeOf(address, userConfig);
	if (route.proxy) {
		throw invalid("args", `ssh: ${address.host} is reached through a jump host or proxy`, {
			message: messages.message("needsJump"),
		});
	}
	const lines = [
		`Host ${address.host}`,
		`  HostName ${route.hostname}`,
		`  Port ${route.port}`,
		...(route.user === undefined ? [] : [`  User ${route.user}`]),
		...(auth === "password" ? NO_SIGN_IN.map((line) => `  ${line}`) : []),
	];
	await mkdir(dirname(file), { recursive: true, mode: 0o700 });
	await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o600 });
}
