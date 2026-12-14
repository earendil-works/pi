// A scripted `pi-env agent` for the Radius machines' forward cases (`machine-forwards.test.ts`), served by the stand-in
// Radius (`radius.ts`) in place of a real daemon on a machine's channel: pi-env's wire protocol (`packages/env/docs/
// protocol.md`: the sync line, then frames) with `hello` (its `features` naming `forwards` unless a case says the agent
// is older) and the forward operations as the agent answers them (`agent.md`, "Forwards": `forwards`, `forwardSet` by
// id or else by port and an equal tag, `forwardRemove` by id or tag), over the machine's own list, which outlives a
// connection as `forwards.json` does and which a case changes freely (a forward made by hand, another Pi's); and the
// file operations a connect places its home with (`realpath`, `lstat`: its one folder). Everything else is refused as
// unknown.

import { isDeepStrictEqual } from "node:util";

/** A forward as the agent keeps it. */
export type AgentForward = { id: string; port: number; name?: string; public: boolean; tag?: unknown };

/** A machine's agent: its forwards (change them freely), and whether it has the `forwards` feature. */
export type ScriptedAgent = { readonly forwards: AgentForward[]; withForwards: boolean };

/** A new scripted agent with no forwards. */
export function scriptedAgent(): ScriptedAgent {
	return { forwards: [], withForwards: true };
}

/** The machine's origin label its forwards' addresses are made with. */
const ORIGIN = "https://machine1.rdtun.example";

const REQUEST = 1;
const RESULT = 2;
const ERROR = 3;

/**
 * One connection to `agent` over a channel: `send` gets its output (the sync line for `token`, then frames); the
 * channel's input goes to the answer's `write`.
 */
export function serveAgent(agent: ScriptedAgent, token: string, send: (bytes: Buffer) => void): (data: Buffer) => void {
	send(Buffer.from(`PI-ENV ${token}\n`));
	let pending = Buffer.alloc(0);
	let next = 1;
	return (data) => {
		pending = Buffer.concat([pending, data]);
		while (pending.byteLength >= 4) {
			const length = pending.readUInt32BE(0);
			if (pending.byteLength < 4 + length) return;
			const type = pending.readUInt8(4);
			const id = pending.readUInt32BE(5);
			const jsonLength = pending.readUInt32BE(9);
			const json = JSON.parse(pending.subarray(13, 13 + jsonLength).toString("utf8")) as Record<string, unknown>;
			pending = pending.subarray(4 + length);
			if (type !== REQUEST) continue;
			try {
				send(
					frame(
						RESULT,
						id,
						answer(agent, json, () => String(next++)),
					),
				);
			} catch (error) {
				send(frame(ERROR, id, error as Record<string, unknown>));
			}
		}
	};
}

/** The agent's answer to request `json` (a thrown object is the error frame's JSON). */
function answer(agent: ScriptedAgent, json: Record<string, unknown>, fresh: () => string): Record<string, unknown> {
	switch (json.op) {
		case "hello":
			return {
				protocol: 1,
				version: "0.0.0-scripted",
				os: "linux",
				arch: "x86_64",
				home: "/home/agent",
				tmpdir: "/tmp",
				separator: "/",
				cwd: "/",
				driveCwds: {},
				pid: 1,
				features: agent.withForwards ? ["forwards"] : [],
			};
		// Its one folder is its home: the connect places it there (`placedFolder`: a realpath, then the folder's kind).
		case "realpath":
			return { path: json.path };
		case "lstat":
			return { name: "agent", kind: "directory", size: 0, mtimeSec: 0, mtimeNsec: 0 };
		case "forwards":
			if (!agent.withForwards) throw unknownOp(json.op);
			return { origin: ORIGIN, forwards: agent.forwards.map(view) };
		case "forwardSet":
			if (!agent.withForwards) throw unknownOp(json.op);
			return { forward: view(set(agent, json, fresh)) };
		case "forwardRemove": {
			if (!agent.withForwards) throw unknownOp(json.op);
			const before = agent.forwards.length;
			const kept = agent.forwards.filter((one) =>
				json.id !== undefined ? one.id !== json.id : !isDeepStrictEqual(one.tag, json.tag),
			);
			agent.forwards.splice(0, agent.forwards.length, ...kept);
			return { removed: before - kept.length };
		}
		default:
			throw unknownOp(json.op);
	}
}

/** `forwardSet` as the agent does it: by id, else the forward of the same port and an equal tag, else a new one. */
function set(agent: ScriptedAgent, json: Record<string, unknown>, fresh: () => string): AgentForward {
	const port = json.port as number;
	const found =
		typeof json.id === "string"
			? agent.forwards.find((one) => one.id === json.id)
			: agent.forwards.find((one) => one.port === port && isDeepStrictEqual(one.tag, json.tag));
	if (typeof json.id === "string" && found === undefined) throw { code: "ENOENT", message: `no forward ${json.id}` };
	if (found !== undefined) {
		found.port = port;
		if (typeof json.name === "string") found.name = json.name.trim() === "" ? undefined : json.name.trim();
		if (typeof json.public === "boolean") found.public = json.public;
		return found;
	}
	const made: AgentForward = { id: `fw${fresh()}`, port, public: json.public === true };
	if (typeof json.name === "string" && json.name.trim() !== "") made.name = json.name.trim();
	if (json.tag !== undefined) made.tag = json.tag;
	agent.forwards.push(made);
	return made;
}

/** `forward` as the agent answers it, its addresses beside the machine's origin. */
function view(forward: AgentForward): Record<string, unknown> {
	return {
		...forward,
		url: `https://fwd--machine1--${forward.id}.rdtun.example`,
		...(forward.public ? { publicUrl: `https://pub--machine1--${forward.id}.rdtun.example` } : {}),
	};
}

/** The refusal of an operation the agent doesn't have. */
function unknownOp(op: unknown): Record<string, unknown> {
	return { code: "EINVAL", message: `unknown operation ${String(op)}` };
}

/** A frame of `type` for request `id` with `json`. */
function frame(type: number, id: number, json: Record<string, unknown>): Buffer {
	const body = Buffer.from(JSON.stringify(json), "utf8");
	const header = Buffer.alloc(13);
	header.writeUInt32BE(9 + body.byteLength, 0);
	header.writeUInt8(type, 4);
	header.writeUInt32BE(id, 5);
	header.writeUInt32BE(body.byteLength, 9);
	return Buffer.concat([header, body]);
}
