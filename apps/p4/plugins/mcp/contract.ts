// The MCP server (`pi.mcp.server`): a Model Context Protocol server Pi's server connects to, over HTTP (its address)
// or as a program it starts on This device and talks to over the program's input and output (stdio). People make one
// at Editor (a stdio one only while they may use This device: it runs code there, `mcp-server.ts`); Edit (people's)
// gives how it connects (`transport`), a new one (`setTransport`), `reconnect`, and `signIn`, which keeps the caller's
// finished sign-in at an HTTP server asking for one (OAuth, `sign-in-flow.ts`). Read (everyone's, Viewer) gives the
// connection's status, its problem when it fails, and the tools the server lists (their names and descriptions); Use
// (the agents', Viewer) gives the tools' input schemas and `call`, a tool called on the server. A make hands over the transport, never a secret. No view: opened anywhere, its
// Settings face shows its Settings part. Data only, with one pure read of a status (`statusProblem`): every facet
// imports it.

import {
	AttemptId,
	arr,
	editor,
	FolderPath,
	flowOf,
	type IdOf,
	lit,
	MessageSchema,
	map,
	method,
	nul,
	obj,
	opt,
	type Static,
	str,
	union,
	unknown,
	viewer,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";

/** An MCP server's address: an `http` or `https` URL. */
export const McpUrl = str({ min: 1, max: 2048, pattern: "^https?://\\S+$" });

/** A program's name or path, as a command line's first word. */
const Command = str({ min: 1, max: 4096, pattern: "^[^\\x00-\\x1f\\x7f]+$" });

/** One of a program's arguments (any text but a NUL, which no argument can hold). */
const Argument = str({ max: 4096, pattern: "^[^\\x00]*$" });

/**
 * How Pi's server reaches an MCP server: over HTTP at `url` (Streamable HTTP), or by starting `command` with `args` on
 * This device in `folder` (its home folder without one), speaking over the program's input and output (`stdio`).
 */
export const McpTransport = union([
	obj({ kind: lit("http"), url: McpUrl }),
	obj({ kind: lit("stdio"), command: Command, args: arr(Argument, { max: 256 }), folder: opt(FolderPath) }),
]);

/** How Pi's server reaches an MCP server (see `McpTransport`). */
export type McpTransport = Static<typeof McpTransport>;

/**
 * What went wrong with a connection: in plain words (`message`), and the error's own words with what the program wrote
 * to its error output, for the person to expand or copy (`details`, `""`: none).
 */
export const Problem = obj({ message: MessageSchema, details: str() });

/** What went wrong with a connection (see `Problem`). */
export type Problem = Static<typeof Problem>;

/**
 * The connection's status: connecting (with the last problem while it tries again, `null` at first), connected, held
 * until someone signs in at the server (it answered HTTP 401, or its sign-in ran out), or failed (it tries again after
 * a pause).
 */
export const McpStatus = union([
	obj({ kind: lit("connecting"), problem: union([Problem, nul()]) }),
	obj({ kind: lit("connected") }),
	obj({ kind: lit("signIn"), problem: Problem }),
	obj({ kind: lit("failed"), problem: Problem }),
]);

/** The connection's status (see `McpStatus`). */
export type McpStatus = Static<typeof McpStatus>;

/** The problem `status` holds: none while connected, or while connecting the first time. */
export function statusProblem(status: McpStatus): Problem | null {
	return status.kind === "connected" ? null : status.problem;
}

/** A tool the server lists: its name, its title and description (`""`: none), as the server gave them. */
export const McpTool = obj({ name: str(), title: str(), description: str() });

/** A tool the server lists (see `McpTool`). */
export type McpTool = Static<typeof McpTool>;

/** A tool to call: its name and its arguments (an object, as the tool's input schema says). */
export const McpToolCall = obj({ tool: str({ min: 1, max: 1024 }), arguments: map(unknown()) });

/** What a make hands over: how the server is reached. */
export const McpServerInput = obj({ transport: McpTransport });

/** What a make hands over (see `McpServerInput`). */
export type McpServerInput = Static<typeof McpServerInput>;

/** An MCP server (see the file's head). */
export const McpServerKind = mcpPlugin.thing("server", {
	version: 1,
	// It may run code on This device or reach out from it: people only.
	make: { atLeast: editor, for: "people" },
	state: {
		/** How the server is reached (`null`: nothing stored, only once it went). */
		transport: union([McpTransport, nul()]),
		status: McpStatus,
		/** The tools the server listed last: kept while it reconnects, emptied by a new transport. */
		tools: arr(McpTool),
		/** The listed tools' input JSON Schemas by tool name, as the server gave them: what a caller needs. */
		inputSchemas: map(unknown()),
	},
	methods: {
		/** Replaces how the server is reached; the connection starts over. */
		setTransport: method(obj({ transport: McpTransport }), nul()),
		/** Starts the connection over now (a server that asked for a sign-in, or one waiting to try again). */
		reconnect: method(undefined, nul()),
		/**
		 * Keeps the caller's finished sign-in `attempt` (the MCP server flow's, at this server's address) as the server's
		 * sign-in, replacing the last; the connection starts over with it.
		 */
		signIn: method(obj({ attempt: AttemptId }), nul()),
		/** Calls tool `tool` with `arguments`: the server's `CallToolResult` (a failed tool says so in it). */
		call: method(McpToolCall, unknown()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["status", "tools"], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "inputSchemas", "call"],
			atLeast: viewer,
		},
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "transport", "setTransport", "reconnect", "signIn"],
			atLeast: editor,
		},
	},
	input: McpServerInput,
});

/** The MCP server's sign-in flow's name (`CredentialFlows`, `sign-in-flow.ts`): the kind's. */
export const MCP_FLOW = flowOf(McpServerKind);

/** An MCP server's id. */
export type McpServerId = IdOf<typeof McpServerKind>;

/** An MCP server's id as a schema. */
export const McpServerId = str<McpServerId>();
