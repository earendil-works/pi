// The server's askpass broker: how an `ssh` or `ssh-add` the server starts gets a password or a passphrase without it
// ever being on a command line, in an environment or on disk. The server grants a secret under a one-time id; the
// program runs with `SSH_ASKPASS` set to a small helper (`SSH_ASKPASS_REQUIRE=force`), which asks the broker's socket for
// that id and prints the answer. Each grant answers a fixed number of times and is then dropped (and the bytes cleared).
// Only the server starts such programs: a worker never gets a grant (its password hosts go through the server's master
// connection). The socket and the helper live in a private folder of the server's; like Pi's agent socket, the folder
// is no boundary between processes of the same OS user.

import { randomBytes } from "node:crypto";
import { chmod, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { join } from "node:path";

/** What a program started with a grant gets in its environment: none of it secret. */
export type AskpassEnv = Readonly<Record<string, string>>;

/** A grant: the environment that lets one program ask for its secret, and its end (the secret dropped). */
export type AskpassGrant = { readonly env: AskpassEnv; revoke(): void };

/** The secrets granted, by one-time id, each with the asks it has left. */
type Grants = Map<string, { readonly secret: Buffer; uses: number }>;

/** The helper `SSH_ASKPASS` runs: asks the broker for its grant's secret and prints it, or fails. */
const HELPER = `
const { connect } = require("node:net");
const socket = connect(process.env.P4_SSH_ASKPASS_SOCKET);
const chunks = [];
socket.on("data", (chunk) => chunks.push(chunk));
socket.on("error", () => process.exit(1));
socket.on("end", () => {
	const answer = Buffer.concat(chunks);
	if (answer.length === 0) process.exit(1);
	process.stdout.write(answer);
	process.stdout.write("\\n");
});
socket.end(process.env.P4_SSH_ASKPASS_ID + "\\n");
`;

/** The broker: see the file's head. */
export class AskpassBroker {
	readonly #server: Server;
	readonly #socket: string;
	readonly #helper: string;
	readonly #grants: Grants;

	private constructor(server: Server, socket: string, helper: string, grants: Grants) {
		this.#server = server;
		this.#socket = socket;
		this.#helper = helper;
		this.#grants = grants;
	}

	/**
	 * Starts a broker in `dir`, a private folder of the server's (its socket and helper go there); the helper runs on
	 * `node` (this process's own by default).
	 */
	static async start(dir: string, node = process.execPath): Promise<AskpassBroker> {
		// A shebang can't hold a path with a space (the Mac app's Node lives in `~/Library/Application Support/…`): a
		// shell script starts Node, quoted, on the helper's code.
		const code = join(dir, "askpass.js");
		await writeFile(code, HELPER, { mode: 0o600 });
		const helper = join(dir, "askpass");
		await writeFile(helper, `#!/bin/sh\nexec ${quoted(node)} ${quoted(code)} "$@"\n`, { mode: 0o700 });
		await chmod(helper, 0o700);
		const socket = join(dir, "askpass.sock");
		// The socket's handler answers from the grants the broker keeps.
		const grants: Grants = new Map();
		const server = createServer((connection) => {
			let asked = "";
			connection.on("data", (chunk: Buffer) => {
				asked += chunk.toString("utf8");
				if (!asked.includes("\n")) return;
				const id = asked.slice(0, asked.indexOf("\n"));
				const grant = grants.get(id);
				if (grant === undefined) {
					connection.end();
					return;
				}
				grant.uses -= 1;
				connection.end(grant.secret);
				if (grant.uses <= 0) {
					grants.delete(id);
					// Cleared once the socket wrote it.
					connection.once("close", () => grant.secret.fill(0));
				}
			});
			connection.on("error", () => {});
		});
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(socket, () => resolve());
		});
		await chmod(socket, 0o600);
		return new AskpassBroker(server, socket, helper, grants);
	}

	/**
	 * Grants `secret` (copied: the caller clears its own) for `uses` asks: the environment a program needs to ask for it.
	 */
	grant(secret: Uint8Array, uses = 1): AskpassGrant {
		const id = randomBytes(16).toString("hex");
		const kept = Buffer.from(secret);
		this.#grants.set(id, { secret: kept, uses });
		return {
			env: {
				SSH_ASKPASS: this.#helper,
				SSH_ASKPASS_REQUIRE: "force",
				P4_SSH_ASKPASS_SOCKET: this.#socket,
				P4_SSH_ASKPASS_ID: id,
			},
			revoke: () => {
				if (this.#grants.get(id)?.secret !== kept) return;
				this.#grants.delete(id);
				kept.fill(0);
			},
		};
	}

	/** Ends the broker: every grant dropped and cleared. */
	async close(): Promise<void> {
		for (const { secret } of this.#grants.values()) secret.fill(0);
		this.#grants.clear();
		await new Promise<void>((resolve) => this.#server.close(() => resolve()));
	}
}

/** `text` as one POSIX shell word. */
function quoted(text: string): string {
	return `'${text.replaceAll("'", "'\\''")}'`;
}
