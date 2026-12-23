// The MCP server's contract (`@earendil-works/pi-roam/v1/mcp`): the kind `pi.mcp.server`, an MCP server Pi's server
// reaches. People make one at Editor, agents at Admin; a stdio one only while the maker may use This device (a
// person's Use, the agents' Work): it runs code there. Agents never sign in. One reached over HTTP may sign in with
// the person's own OAuth client, an app registered with the service beforehand (`McpOAuthClient`), instead of Pi
// identifying itself. Its alias names its tools (its name unless set). A make hands over the transport, and that
// client's secret only as the one-time handle the plugin's own page staged it under, never itself. No view: opened
// anywhere, its Settings face shows its Settings part.

import {
	admin,
	arr,
	type Brand,
	bool,
	editor,
	FolderPath,
	type IdOf,
	int,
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

/** An OAuth client ID: printable ASCII, no space. */
const ClientId = str({ min: 1, max: 1024, pattern: "^[\\x21-\\x7e]+$" });

/**
 * The person's own OAuth client at an MCP server: an app they registered with the service beforehand, which its
 * sign-in then uses instead of Pi identifying itself (a service without dynamic client registration takes no other).
 * `clientId`: the app's client ID, no secret. `callbackPort`: the port of the loopback return address registered with
 * it (`http://127.0.0.1:<port>/callback`), any free port without one. The names are the `oauth` object's of
 * `mcp.json`. Its client secret is never part of it: only whether one is set shows (`clientSecretSet`).
 */
export const McpOAuthClient = obj({
	clientId: ClientId,
	callbackPort: opt(int({ min: 1, max: 65_535 })),
});

/** The person's own OAuth client at an MCP server (see `McpOAuthClient`). */
export type McpOAuthClient = Static<typeof McpOAuthClient>;

/** A program's name or path, as a command line's first word. */
const Command = str({ min: 1, max: 4096, pattern: "^[^\\x00-\\x1f\\x7f]+$" });

/** One of a program's arguments (any text but a NUL, which no argument can hold). */
const Argument = str({ max: 4096, pattern: "^[^\\x00]*$" });

/** A program Pi's server starts on This device, its folder placed there. */
const StdioTransport = obj({
	kind: lit("stdio"),
	command: Command,
	args: arr(Argument, { max: 256 }),
	folder: opt(FolderPath),
});

/** A program as a request names it, its folder as typed. */
const StdioTransportInput = obj({
	kind: lit("stdio"),
	command: Command,
	args: arr(Argument, { max: 256 }),
	folder: opt(TypedPath),
});

/**
 * How Pi's server reaches an MCP server: over HTTP at `url` (Streamable HTTP), signing in there with the person's own
 * client `oauth` (without one Pi identifies itself), or by starting `command` with `args` on This device in `folder`
 * (its home folder without one; placed: This device's spelling), speaking over the program's input and output
 * (`stdio`). As stored and answered; a request names it as `McpTransportInput`.
 */
export const McpTransport = union([
	obj({ kind: lit("http"), url: McpUrl, oauth: opt(McpOAuthClient) }),
	StdioTransport,
]);

/** How Pi's server reaches an MCP server (see `McpTransport`). */
export type McpTransport = Static<typeof McpTransport>;

/** A transport as a request names it (`McpTransport`, a stdio folder as typed: the server places it on This device). */
export const McpTransportInput = union([
	obj({ kind: lit("http"), url: McpUrl, oauth: opt(McpOAuthClient) }),
	StdioTransportInput,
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
 * What a make hands over: how the server is reached, the sign-in source it reaches it with (`source`, a name in
 * `McpSignInSources`: only that source's plugin's server code makes one, at the source's address), and its own
 * client's secret (`clientSecretHandle`: the one-time handle the maker's page staged it under, never the secret; a
 * person's make only).
 */
export const McpServerInput = obj({
	transport: McpTransportInput,
	source: opt(str({ min: 1, max: 200 })),
	clientSecretHandle: opt(str({ min: 1, max: 100 })),
});

/** What a make hands over (see `McpServerInput`). */
export type McpServerInput = Static<typeof McpServerInput>;

/**
 * An MCP server's alias: what its tools' names start with (`mcp__<alias>__…`) and its key (`serverKey`: the alias and
 * the address) is made of; `""`: the thing's name, followed as it changes.
 */
export const McpAlias = str({ max: 100, pattern: "^[^\\x00-\\x1f\\x7f]*$" });

/** A client secret as a person enters it: the service's own text, no whitespace or control character in it. */
export const McpClientSecret = str({ min: 1, max: 4096, pattern: "^[^\\s\\x00-\\x1f\\x7f]+$" });

/** Version 1's transport: no client of the person's own. */
const TransportV1 = union([obj({ kind: lit("http"), url: McpUrl }), StdioTransport]);

/** Version 1's transport as a request named it. */
const TransportInputV1 = union([obj({ kind: lit("http"), url: McpUrl }), StdioTransportInput]);

/**
 * Version 1 of the MCP server's kind, the history's start: every server signed in to as Pi, or through its source. A
 * holder built against it is still served (`mcp-server.ts`, `accepts`).
 */
const McpServerKindV1 = mcpPlugin.thing("server", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	state: {
		transport: union([TransportV1, nul()]),
		status: McpStatus,
		tools: arr(McpTool),
		inputSchemas: map(unknown()),
		signedIn: bool(),
		instructions: str(),
		outputSchemas: map(unknown()),
		source: union([nul(), obj({ label: MessageSchema })]),
		alias: McpAlias,
	},
	methods: {
		setTransport: method(obj({ transport: TransportInputV1 }), nul()),
		reconnect: method(undefined, nul()),
		call: method(McpToolCall, unknown()),
		startSignIn: method(obj({ method: str({ min: 1, max: 100 }) }), AttemptId),
		signIn: method(obj({ attempt: AttemptId }), nul()),
		signOut: method(obj({}), nul()),
		setAlias: method(obj({ alias: McpAlias }), nul()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["status", "tools", "source", "alias"], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "inputSchemas", "outputSchemas", "instructions", "call"],
			atLeast: viewer,
		},
		configure: {
			label: messages.message("tickConfigure"),
			gives: ["read", "transport", "setTransport", "setAlias", "reconnect"],
			atLeast: { people: editor, agents: admin },
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["configure", "signedIn", "startSignIn", "signIn", "signOut"],
			atLeast: editor,
		},
	},
	input: obj({ transport: TransportInputV1, source: opt(str({ min: 1, max: 200 })) }),
});

/**
 * An MCP server (see the file's head). Its state: how it is reached (`transport`), the connection's `status` and the
 * tools the server listed last (`tools`, kept while it reconnects, emptied by a new transport), the sign-in source it
 * reaches its address with (`source`: what it is signed in through, `null`: none), its `alias` (`""` follows the
 * thing's name: it names the tools only, the sign-in stays the thing's), their input and output JSON Schemas by tool
 * name and what the server says of itself and its tools (`inputSchemas`, `outputSchemas`, `instructions` from
 * `initialize`, `""`: none: what a caller needs), whether a sign-in is kept (`signedIn`), whether its own client has a
 * secret (`clientSecretSet`: the secret itself is never answered). Its methods: `setTransport`, `setAlias`,
 * `reconnect`, the sign-in (`startSignIn` starts the caller's, its attempt their page follows; `signIn` keeps their
 * finished one, started for this server at its address and client ID now; `signOut` drops it), `setClientSecret` (its
 * own client's secret, `null` removing it, for the address and client ID the person entered it for: refused once the
 * server has another), `call`. Another address or client ID drops the sign-in and the secret; a server with a source
 * refuses a new transport, a sign-in and a secret. Its ticks: Read (Viewer) gives `status`, `tools`, `source` and
 * `alias`; Use (agents, Viewer) gives `inputSchemas`, `outputSchemas`, `instructions` and `call`; Configure (people at
 * Editor, agents at Admin) gives `transport`, `setTransport`, `setAlias` and `reconnect`; Edit (people at Editor) gives
 * Configure, `signedIn`, the sign-in (`startSignIn`, `signIn`, `signOut`), `clientSecretSet` and `setClientSecret`.
 * Agents make one at Admin of the place (people at Editor), a stdio one under the machine rule (an agent needs Work on
 * This device); they never sign in nor set a secret, they ask a person to (`McpSignInRequest`).
 */
export const McpServerKind = McpServerKindV1.evolve(
	(e) =>
		e
			.state("transport", union([McpTransport, nul()]))
			.args("setTransport", obj({ transport: McpTransportInput }))
			.addState("clientSecretSet", bool())
			.addMethod(
				"setClientSecret",
				obj({ url: McpUrl, clientId: ClientId, secret: union([McpClientSecret, nul()]) }),
				nul(),
			)
			.changeTick("edit", {
				gives: ["configure", "signedIn", "startSignIn", "signIn", "signOut", "clientSecretSet", "setClientSecret"],
			}),
	{ input: McpServerInput },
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
