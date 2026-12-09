// A pi-env connection's byte stream through the server's relay (`relay.ts`), for the server's own connections and a
// worker's alike: it connects to the relay's socket, writes `<ticket> <token>\n`, waits for `ok` (or `error <key>`,
// which fails the start with that key), then passes bytes. Imports only Node and types, so both facets use it.

import { connect } from "node:net";
import type { Transport, TransportEvents } from "@earendil-works/p4/v1/worker";
import type { RadiusTarget } from "./contract.ts";

/** A byte stream to the machine through the relay at `target`, for the pi-env session `token`. */
export function relayed(target: RadiusTarget, token: string, events: TransportEvents): Promise<Transport> {
	return new Promise((resolve, reject) => {
		const socket = connect(target.socket);
		let answer = Buffer.alloc(0);
		let open = false;
		const transport: Transport = { write: (data) => socket.write(data), close: () => socket.end() };
		socket.on("connect", () => socket.write(`${target.ticket} ${token}\n`));
		socket.on("data", (chunk: Buffer) => {
			if (open) return events.data(chunk);
			answer = Buffer.concat([answer, chunk]);
			const end = answer.indexOf("\n");
			if (end < 0) return;
			const line = answer.subarray(0, end).toString("utf8");
			if (line !== "ok") return reject(new Error(`radius-machines: refused (${line.replace(/^error /, "")})`));
			open = true;
			resolve(transport);
			const rest = answer.subarray(end + 1);
			if (rest.length > 0) events.data(rest);
		});
		socket.on("error", (error) => {
			if (open) events.end(`The connection through the server's relay failed: ${error.message}`);
			else reject(new Error(`radius-machines: the server's relay can't be reached: ${error.message}`));
		});
		socket.on("close", () => {
			if (open) events.end("The connection through Radius closed");
			else reject(new Error("radius-machines: the server's relay closed the connection"));
		});
	});
}
