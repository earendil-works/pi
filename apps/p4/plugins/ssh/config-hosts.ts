// `SshConfigHosts` on the server, for owners only (`admitOwner`): the `Host` aliases of the server user's
// `~/.ssh/config` (patterns, negations and comments left out; its `Include`s not followed), each with the port and user
// ssh gives it (`ssh -G`, a few at a time), for the Host field's suggestions. The configuration is the server user's own: other people never see
// it, as they never use it (this machine's SSH setup is an owner's).

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { SshConfigHosts } from "./own.ts";

/** An alias with its port and user. */
type ConfigHost = { alias: string; port?: number; user?: string };

/** Serves `SshConfigHosts` on `host`. */
export function serveConfigHosts(host: FacetHost<P4Principal>): void {
	host.serve(SshConfigHosts, () => ({ list: () => configHosts() }), { admit: admitOwner });
}

/** The aliases of `~/.ssh/config` with their port and user, in the file's order. */
async function configHosts(): Promise<ConfigHost[]> {
	const text = await readFile(join(homedir(), ".ssh", "config"), "utf8").catch(() => "");
	const aliases = [...aliasesOf(text)];
	// `ssh -G` a few at a time: a long config never starts one process per alias at once.
	const found: ConfigHost[] = new Array(aliases.length);
	let next = 0;
	const lookUp = async () => {
		while (next < aliases.length) {
			const at = next++;
			found[at] = await lookedUp(aliases[at]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(LOOKUPS, aliases.length) }, lookUp));
	return found;
}

/** How many `ssh -G` run at once. */
const LOOKUPS = 4;

/** The `Host` aliases of config `text`, each once: patterns, negations and a comment after the names left out. */
export function aliasesOf(text: string): Set<string> {
	const aliases = new Set<string>();
	for (const line of text.split("\n")) {
		const match = /^\s*Host\s+([^#]+)/i.exec(line);
		if (match === null) continue;
		for (const alias of match[1]!.trim().split(/\s+/)) {
			if (alias !== "" && !/[*?!]/.test(alias) && !alias.startsWith("-")) aliases.add(alias);
		}
	}
	return aliases;
}

/** `alias` with the port and user `ssh -G` gives it. */
async function lookedUp(alias: string): Promise<ConfigHost> {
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
	return { alias, ...(Number.isInteger(port) && port > 0 ? { port } : {}), ...(user === undefined ? {} : { user }) };
}
