// The server's relay for every channel to a Radius machine: the owner's Radius bearer never leaves the server, so each
// pi-env connection to a machine (the server's own and each worker's) runs through one local socket of the server's,
// in a short private folder (`socketFolder`: Unix socket paths take about 100 bytes). A refusal answers only
// `error <message key>`: its words stay on the server. A ticket is random, one per holder of a machine; revoking it, or
// closing a holder's or a machine's channels, ends its connections at once, those still opening included. The socket
// is no boundary between processes of the server's OS user (as with the SSH hosts' sockets).

import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Transport, TransportEvents } from "@earendil-works/pi-roam/v1/server";
import type { RadiusMachineId } from "./contract.ts";
import { messages } from "./messages.ts";
import type { RadiusTarget } from "./own.ts";
import { problemOf } from "./problems.ts";

/** What a ticket stands for: its holder's key and machine, and what its opener needs. */
export type Ticketed = { readonly key: string; readonly machine: RadiusMachineId };

/** Opens `ticketed`'s channel for the pi-env session `token`; `signal` aborts an opening its connection left. */
export type OpenChannel<T extends Ticketed> = (
	ticketed: T,
	token: string,
	events: TransportEvents,
	signal: AbortSignal,
) => Promise<Transport>;

/** What a failure to open a channel that is no problem of the plugin's says. */
const CONNECT_FAILED = messages.message("connectFailed");

/** The longest line a connection sends: a ticket (64), a space and a token (64). */
const LINE_MAX = 200;

/** The relay: see the file's head. */
export class Relay<T extends Ticketed> {
	readonly socket: string;
	readonly #server: Server;
	readonly #dir: string | undefined;
	readonly #tickets = new Map<string, T>();
	readonly #byKey = new Map<string, string>();
	// Each holder's connections, opening or open, by its key.
	readonly #open = new Map<string, Set<Socket>>();

	private constructor(socket: string, server: Server, dir: string | undefined) {
		this.socket = socket;
		this.#server = server;
		this.#dir = dir;
	}

	/** Starts the relay of the Pi whose data directory is `dataDir`, opening channels with `open`. */
	static async start<T extends Ticketed>(dataDir: string, open: OpenChannel<T>): Promise<Relay<T>> {
		const name = `pi-radius-${createHash("sha256").update(dataDir).digest("hex").slice(0, 8)}`;
		let dir: string | undefined;
		let socket: string;
		if (process.platform === "win32") socket = `\\\\.\\pipe\\${name}-${randomBytes(8).toString("hex")}`;
		else {
			dir = await socketFolder(name, "/relay.sock".length);
			// Made new, private, by this process: what a crashed server left there goes first.
			await rm(dir, { recursive: true, force: true });
			await mkdir(dir, { mode: 0o700 });
			socket = join(dir, "relay.sock");
		}
		const relay: Relay<T> = new Relay(
			socket,
			createServer((client) => relay.#serve(client, open)),
			dir,
		);
		await new Promise<void>((resolve, reject) => {
			relay.#server.once("error", reject);
			relay.#server.listen(socket, () => resolve());
		});
		return relay;
	}

	/** The target of `ticketed`'s holder: the socket and its ticket, the same while it isn't revoked. */
	issue(ticketed: T): RadiusTarget {
		let ticket = this.#byKey.get(ticketed.key);
		if (ticket === undefined) {
			ticket = randomBytes(32).toString("hex");
			this.#byKey.set(ticketed.key, ticket);
			this.#tickets.set(ticket, ticketed);
		}
		return { socket: this.socket, ticket };
	}

	/** Revokes holder `key`'s ticket and closes its connections. */
	revoke(key: string): void {
		const ticket = this.#byKey.get(key);
		if (ticket !== undefined) this.#tickets.delete(ticket);
		this.#byKey.delete(key);
		this.close(key);
	}

	/** Revokes every ticket of machine `machine`, closing their connections. */
	revokeMachine(machine: RadiusMachineId): void {
		for (const ticketed of [...this.#tickets.values()]) if (ticketed.machine === machine) this.revoke(ticketed.key);
	}

	/** Closes holder `key`'s connections, opening or open; its ticket stays. */
	close(key: string): void {
		for (const client of this.#open.get(key) ?? []) client.destroy();
	}

	/** Closes every connection, opening or open; the tickets stay. */
	closeAll(): void {
		for (const key of this.#open.keys()) this.close(key);
	}

	/** Closes the socket and every connection through it, and removes its folder. */
	async end(): Promise<void> {
		this.closeAll();
		await new Promise<void>((resolve) => this.#server.close(() => resolve()));
		if (this.#dir !== undefined) await rm(this.#dir, { recursive: true, force: true });
	}

	/** Serves one connection: its line, then the machine's channel. */
	#serve(client: Socket, open: OpenChannel<T>): void {
		let transport: Transport | undefined;
		const opening = new AbortController();
		let head = Buffer.alloc(0);
		const onHead = (chunk: Buffer) => {
			head = Buffer.concat([head, chunk]);
			const end = head.indexOf("\n");
			// A line longer than any ticket and token is no relay connection's.
			if (end < 0 && head.length > LINE_MAX) client.destroy();
			if (end < 0) return;
			client.off("data", onHead);
			client.pause();
			const [ticket = "", token = ""] = head.subarray(0, end).toString("utf8").split(" ");
			const rest = head.subarray(end + 1);
			void this.#connect(client, open, ticket, token, opening.signal).then((opened) => {
				transport = opened;
				if (opened === undefined) return;
				if (rest.length > 0) opened.write(rest);
				client.on("data", (data: Buffer) => opened.write(data));
				client.resume();
			});
		};
		client.on("data", onHead);
		client.on("error", () => client.destroy());
		client.on("close", () => {
			opening.abort();
			transport?.close();
		});
	}

	/** Opens ticket `ticket`'s channel for `token` with its bytes to `client`, answering the connection's line. */
	async #connect(
		client: Socket,
		open: OpenChannel<T>,
		ticket: string,
		token: string,
		signal: AbortSignal,
	): Promise<Transport | undefined> {
		const ticketed = this.#tickets.get(ticket);
		if (ticketed === undefined || !/^[0-9a-f]{1,64}$/.test(token)) {
			client.end("error staleTarget\n");
			return undefined;
		}
		const held = this.#open.get(ticketed.key) ?? new Set();
		this.#open.set(ticketed.key, held.add(client));
		client.on("close", () => {
			held.delete(client);
			if (held.size === 0 && this.#open.get(ticketed.key) === held) this.#open.delete(ticketed.key);
		});
		const events: TransportEvents = { data: (chunk) => client.write(chunk), log: () => {}, end: () => client.end() };
		try {
			const transport = await open(ticketed, token, events, signal);
			// Closed while the channel opened (its holder left, or was revoked).
			if (client.destroyed) {
				transport.close();
				return undefined;
			}
			client.write("ok\n");
			return transport;
		} catch (error) {
			// Only the message's key: the problem's details stay on the server.
			const key = problemOf(error, CONNECT_FAILED).message.key;
			client.end(`error ${key}\n`);
			return undefined;
		}
	}
}

/** The longest socket path macOS binds, in bytes; elsewhere the folder never moves. */
const MAX_DARWIN_SOCKET_PATH_BYTES = 103;

/**
 * The folder `name` for sockets whose paths below it take at most `longest` more bytes: `<tmpdir()>/<name>` when such a
 * path fits; on macOS, where `TMPDIR` may name a long folder (a Nix shell's), else `<DARWIN_USER_TEMP_DIR>/<name>`,
 * short and private to the user whatever the environment says (`packages/env/docs/paths.md`, "Short paths for
 * sockets"; the SSH plugin's `socket-folder.ts` is the same rule). Elsewhere the first, also when too long.
 */
async function socketFolder(name: string, longest: number): Promise<string> {
	const usual = join(tmpdir(), name);
	if (process.platform !== "darwin" || Buffer.byteLength(usual) + longest <= MAX_DARWIN_SOCKET_PATH_BYTES)
		return usual;
	const { stdout } = await promisify(execFile)("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" });
	const said = stdout.trim();
	// A trust boundary: another program's output.
	if (!said.startsWith("/")) throw new Error(`radius: getconf DARWIN_USER_TEMP_DIR said "${said}"`);
	return join(said, name);
}
