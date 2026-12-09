// `SshConfigHosts` on the server, for owners only (`admitOwner`): the `Host` aliases of the server user's
// `~/.ssh/config` (patterns and negations left out; its `Include`s not followed), each with the port and user ssh gives
// it (`ssh -G`), for the Host field's suggestions. The configuration is the server user's own: other people never see
// it, as they never use it (this machine's SSH setup is an owner's).

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { SshConfigHosts } from "./contract.ts";

/** Serves `SshConfigHosts` on `host`. */
export function serveConfigHosts(host: FacetHost<P4Principal>): void {
	host.serve(SshConfigHosts, () => ({ list: () => configHosts() }), { admit: admitOwner });
}

/** The aliases of `~/.ssh/config` with their port and user, in the file's order. */
async function configHosts(): Promise<{ alias: string; port?: number; user?: string }[]> {
	const text = await readFile(join(homedir(), ".ssh", "config"), "utf8").catch(() => "");
	const aliases = new Set<string>();
	for (const line of text.split("\n")) {
		const match = /^\s*Host\s+(.+)$/i.exec(line);
		if (match === null) continue;
		for (const alias of match[1]!.trim().split(/\s+/)) {
			if (!/[*?!]/.test(alias) && !alias.startsWith("-")) aliases.add(alias);
		}
	}
	return Promise.all(
		[...aliases].map(async (alias) => {
			const printed = await new Promise<string>((resolve) =>
				execFile("ssh", ["-G", "--", alias], (error, stdout) => resolve(error === null ? stdout : "")),
			);
			const option = (name: string) =>
				printed
					.split("\n")
					.find((line) => line.startsWith(`${name} `))
					?.slice(name.length + 1)
					.trim();
			const port = Number(option("port"));
			const user = option("user");
			return {
				alias,
				...(Number.isInteger(port) && port > 0 ? { port } : {}),
				...(user === undefined ? {} : { user }),
			};
		}),
	);
}
