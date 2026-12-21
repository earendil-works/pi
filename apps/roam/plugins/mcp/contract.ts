// The MCP server's contract (`@earendil-works/pi-roam/v1/mcp`): the kind `pi.mcp.server`, an MCP server Pi's server reaches.
// People make one at Editor, agents at Admin; a stdio one only while the maker may use This device (a person's Use, the
// agents' Work): it runs code there. Agents never sign in. Its alias names its tools (its name unless set). A make
// hands over the transport, never a secret. No view: opened anywhere, its Settings face shows its Settings part.

import {
	admin,
	arr,
	type Brand,
	bool,
	editor,
	FolderPath,
	type IdOf,
	lit,
	MessageSchema,
	map,
	method,
	nul,
	obj,
	opt,
	Problem,
	type Static,
	str,
	TypedPath,
	union,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** An MCP server's address: an `http` or `https` URL. */
export const McpUrl = str({ min: 1, max: 2048, pattern: "^https?://\\S+$" });

/** A program's name or path, as a command line's first word. */
const Command = str({ min: 1, max: 4096, pattern: "^[^\\x00-\\x1f\\x7f]+$" });

/** One of a program's arguments (any text but a NUL, which no argument can hold). */
const Argument = str({ max: 4096, pattern: "^[^\\x00]*$" });

/**
 * How Pi's server reaches an MCP server: over HTTP at `url` (Streamable HTTP), or by starting `command` with `args` on
 * This device in `folder` (its home folder without one; placed: This device's spelling), speaking over the program's
 * input and output (`stdio`). As stored and answered; a request names it as `McpTransportInput`.
 */
export const McpTransport = union([
	obj({ kind: lit("http"), url: McpUrl }),
	obj({ kind: lit("stdio"), command: Command, args: arr(Argument, { max: 256 }), folder: opt(FolderPath) }),
]);

/** How Pi's server reaches an MCP server (see `McpTransport`). */
export type McpTransport = Static<typeof McpTransport>;

/** A transport as a request names it (`McpTransport`, a stdio folder as typed: the server places it on This device). */
export const McpTransportInput = union([
	obj({ kind: lit("http"), url: McpUrl }),
	obj({ kind: lit("stdio"), command: Command, args: arr(Argument, { max: 256 }), folder: opt(TypedPath) }),
]);

/** A transport as a request names it (see `McpTransportInput`). */
export type McpTransportInput = Static<typeof McpTransportInput>;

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

/** A tool the server lists: its name, its title and description (`""`: none), as the server gave them. */
export const McpTool = obj({ name: str(), title: str(), description: str() });

/** A tool the server lists (see `McpTool`). */
export type McpTool = Static<typeof McpTool>;

/** A tool to call: its name and its arguments (an object, as the tool's input schema says). */
export const McpToolCall = obj({ tool: str({ min: 1, max: 1024 }), arguments: map(unknown()) });

/**
 * What a make hands over: how the server is reached, and the sign-in source it reaches it with (`source`, a name in
 * `McpSignInSources`: only that source's plugin's server code makes one, at the source's address).
 */
export const McpServerInput = obj({ transport: McpTransportInput, source: opt(str({ min: 1, max: 200 })) });

/** Version 1's make input: how the server is reached. */
const McpServerInputV1 = obj({ transport: McpTransportInput });

/** What a make hands over (see `McpServerInput`). */
export type McpServerInput = Static<typeof McpServerInput>;

/** Version 1 of the MCP server: its tools with their input schemas under Read, no sign-in. */
const McpServerV1 = mcpPlugin.thing("server", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: {
		transport: union([McpTransport, nul()]),
		status: McpStatus,
		tools: arr(obj({ name: str(), title: str(), description: str(), inputSchema: unknown() })),
	},
	methods: {
		setTransport: method(obj({ transport: McpTransportInput }), nul()),
		reconnect: method(undefined, nul()),
		call: method(McpToolCall, unknown()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["status", "tools"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read", "call"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "transport", "setTransport", "reconnect"],
			atLeast: editor,
		},
	},
	input: McpServerInputV1,
});

/**
 * Version 2 of the MCP server: Read's tools without their input schemas (`inputSchemas`, Use's), and the sign-in
 * (`signedIn`, `startSignIn`, `signIn`, `signOut`, Edit's).
 */
const McpServerV2 = McpServerV1.evolve(
	(e) =>
		e
			.state("tools", arr(McpTool))
			.addState("inputSchemas", map(unknown()))
			.addState("signedIn", bool())
			.addMethod("startSignIn", obj({ method: str({ min: 1, max: 100 }) }), AttemptId)
			.addMethod("signIn", obj({ attempt: AttemptId }), nul())
			.addMethod("signOut", obj({}), nul())
			.changeTick("use", { gives: ["read", "inputSchemas", "call"] })
			.changeTick("edit", {
				gives: ["read", "transport", "signedIn", "setTransport", "reconnect", "startSignIn", "signIn", "signOut"],
			}),
	{ input: McpServerInputV1 },
);

/** Version 3 of the MCP server: the server's `instructions` and its tools' `outputSchemas`, Use's. */
const McpServerV3 = McpServerV2.evolve((e) =>
	e
		.addState("instructions", str())
		.addState("outputSchemas", map(unknown()))
		.changeTick("use", { gives: ["read", "inputSchemas", "outputSchemas", "instructions", "call"] }),
);

/** Version 4 of the MCP server: its sign-in `source`. */
const McpServerV4 = McpServerV3.evolve(
	(e) =>
		e
			.addState("source", union([nul(), obj({ label: MessageSchema })]))
			.changeTick("read", { gives: ["status", "tools", "source"] }),
	{ input: McpServerInput },
);

/**
 * An MCP server's alias: what its tools' names start with (`mcp__<alias>__…`) and its key (`serverKey`: the alias and
 * the address) is made of; `""`: the thing's name, followed as it changes.
 */
export const McpAlias = str({ max: 100, pattern: "^[^\\x00-\\x1f\\x7f]*$" });

/**
 * Version 5 of the MCP server. Its state: how it is reached (`transport`, Edit's), the connection's
 * `status` and the tools the server listed last (`tools`, kept while it reconnects, emptied by a new transport;
 * Read's), the sign-in source it reaches its address with (`source`: what it is signed in through, `null`: none;
 * Read's), their input and output JSON Schemas by tool name and what the server says of itself and its tools
 * (`inputSchemas`, `outputSchemas`, `instructions` from `initialize`, `""`: none; Use's: what a caller needs), whether
 * a sign-in is kept (`signedIn`, Edit's). Its methods: `setTransport`, `reconnect`, the sign-in (`startSignIn` starts
 * the caller's, its attempt their page follows; `signIn` keeps their finished one, started for this server at its
 * address now; `signOut` drops it) under Edit, `call` under Use; a server with a source refuses a new transport and a
 * sign-in. Version 4 added `source` (state and input); older holders are refused (a page from before reloads).
 * Version 5 added the `alias` (Read's: `""` follows the thing's name) and `setAlias` (Edit's): it names the tools only,
 * the sign-in stays the thing's.
 */
const McpServerV5 = McpServerV4.evolve((e) =>
	e
		.addState("alias", McpAlias)
		.addMethod("setAlias", obj({ alias: McpAlias }), nul())
		.changeTick("read", { gives: ["status", "tools", "source", "alias"] })
		.changeTick("edit", {
			gives: [
				"read",
				"transport",
				"signedIn",
				"setTransport",
				"setAlias",
				"reconnect",
				"startSignIn",
				"signIn",
				"signOut",
			],
		}),
);

/**
 * An MCP server (see the file's head): version 6, version 5's state and methods (above) under these ticks: Read
 * (Viewer) gives `status`, `tools`, `source` and `alias`; Use (agents, Viewer) gives `inputSchemas`, `outputSchemas`,
 * `instructions` and `call`; Configure (people at Editor, agents at Admin) gives `transport`, `setTransport`,
 * `setAlias` and `reconnect`; Edit (people at Editor) gives Configure, `signedIn` and the sign-in (`startSignIn`,
 * `signIn`, `signOut`). Agents make one at Admin of the place (people at Editor), a stdio one under the machine rule
 * (an agent needs Work on This device); they never sign in, they ask a person to (`McpSignInRequest`).
 */
export const McpServerKind = McpServerV5.evolve(
	(e) =>
		e
			.addTick("configure", {
				label: messages.message("tickConfigure"),
				gives: ["read", "transport", "setTransport", "setAlias", "reconnect"],
			})
			.changeTick("edit", { gives: ["configure", "signedIn", "startSignIn", "signIn", "signOut"] }),
	{
		make: { atLeast: { people: editor, agents: admin } },
		atLeast: { configure: { people: editor, agents: admin } },
	},
);

/** An MCP server's id. */
export type McpServerId = IdOf<typeof McpServerKind>;

/** An MCP server's id as a schema. */
export const McpServerId = str<McpServerId>();

/**
 * An MCP server's key: what tells one server from another wherever it is configured (an MCP server thing, an
 * `mcp.json` entry), pi's `<namespace>|<url>`, with the machine for a loopback address (minted by the plugin's
 * `serverKey` alone).
 */
export type McpServerKey = Brand<string, "pi.mcp.server-key">;

/** An MCP server's key as a schema. */
export const McpServerKey = str<McpServerKey>({ min: 1, max: 4096 });
