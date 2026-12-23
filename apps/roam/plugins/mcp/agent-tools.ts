// The MCP server kind's tools for a session's agents (target §6): make one, read it (`config`), change how it is
// reached and its alias, reconnect it, and ask a person to sign in. Agents make one at Admin of the place and change
// one through `configure` (Admin); a stdio one needs Work on This device, checked on the server as for a person's make
// (the machine rule). They never sign in: `ask_sign_in` raises `McpSignInRequest`, whose card in the asking
// conversation draws the server's Sign in row for a person. The server's own tools stay in its `mcp__<server>`
// namespace (`worker.ts`). Nothing is held for these tools: each opens the server for its call.

import {
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	invalid,
	isChordError,
	type MessageData,
	type NativeWatchable,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	SessionRequestReceipt,
	str,
	ThingPlace,
	thingsMessages,
	union,
	until,
	Workspace,
	WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { McpAlias, McpServerId, McpServerKind, type McpStatus, McpTransport, McpTransportInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { asksSignIn, firstConnect } from "./own.ts";
import { SERVICES } from "./services.ts";
import { McpSignInRequest } from "./sign-in-request.ts";

/** Where a server's id comes from, as the tools' descriptions say it. */
const SERVER_FROM = `\`server\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The request's receipt and settlement say nothing about the live connection. */
const CHECK_CONNECTION =
	`A \`resolved\` notice means someone acknowledged the request. Call ${agentTool(McpServerKind.name, "config")} ` +
	"with the same `server` before reporting success or using its tools. Only `connected` means the server is ready.";

/** How a transport is written, as the tools' descriptions say it. */
const TRANSPORT_NOTE =
	'`transport` is `{ kind: "http", url, oauth? }` (Streamable HTTP at an http or https address; `oauth: { clientId, ' +
	"callbackPort? }` only for a service that needs an app registered beforehand, with the return address " +
	'`http://127.0.0.1:<callbackPort>/callback`; left out, Pi identifies itself) or `{ kind: "stdio", ' +
	"command, args, folder? }` (a program Pi's server starts on This device, `folder` a full path, its home folder " +
	"without one; needs Work on This device). Never put a secret in it: a person enters an app's client secret in the " +
	"server's Settings. A server that needs a sign-in asks for one (status `signIn`); a person signs in after " +
	`${agentTool(McpServerKind.name, "ask-sign-in")}. ` +
	SERVICES.map(
		({ name, url }) =>
			`${name} is \`${url}\`: without \`oauth\` its Settings walk a person through creating the app; Pi asks it ` +
			"only for permission to read.",
	).join(" ");

/** The server's id, described for the model. */
const Server = described(McpServerId, `The MCP server: ${SERVER_FROM}.`);

/** What `config` answers of a server. */
const ServerInfo = obj({
	name: described(str(), "The server's name."),
	alias: described(
		str(),
		'Its alias: its tools are `mcp__<alias>__<tool>` in the code-mode namespace `mcp__<alias>`; `""` uses its name.',
	),
	status: described(
		oneOf("connecting", "connected", "signIn", "failed"),
		"`connected`; `connecting` (it tries again by itself); `signIn`: a person must sign in (`ask_sign_in`); `failed` " +
			"(it tries again after a pause; `problem` says why).",
	),
	problem: described(union([str(), nul()]), "What went wrong last, in words; `null`: nothing."),
	tools: described(arr(str()), "The names of the tools it lists."),
	transport: described(
		union([McpTransport, nul()]),
		"How it is reached; `null`: you may not configure it (that needs Admin).",
	),
	sourced: described(
		bool(),
		"Whether its address and sign-in come from a sign-in source (another plugin's account): nobody changes them here.",
	),
});

/** The MCP server kind's tools for the agents, as `thingTools` takes them. */
export const AGENT_TOOLS: KindToolsDeclaration = {
	description:
		"MCP servers: make, configure, ask a person to sign in; their tools reach the agents at and below their place.",
	instructions:
		"A server's own tools are in the code-mode namespace `mcp__<alias>` once it connects; read its status with " +
		"`config`. When the status is `signIn`, ask a person with `ask_sign_in`. You never sign in yourself. " +
		CHECK_CONNECTION,
	tools: ({ here }) => [make(here), config(), configure(), reconnect(), askSignIn(here)],
};

/** `make`: an MCP server at a place, reached through `transport`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes an MCP server in your session, or in a place (${WORKSPACE_FROM}; needs Admin there), whose tools reach ` +
			`the agents at and below it; \`name\` also names its tools (\`mcp__<name>__…\`, letters and digits with \`_\` ` +
			`between words, at most 30 characters) until you set an alias. ${TRANSPORT_NOTE} ` +
			`Answers \`{ server }\`; read its status with ${agentTool(McpServerKind.name, "config")}. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }), transport: McpTransportInput }),
		structuredOutputSchema: obj({ server: McpServerId }),
		execute: async ({ workspace, name, transport }, _api, context) =>
			answered({
				server: await chord(
					(ctx) => makeAsAgents(here, workspace, McpServerKind, { name, input: { transport } }, ctx),
					context,
				),
			}),
	});
}

/** `config`: a server's status, problem, tools, alias and (with `configure`) how it is reached. */
function config() {
	return defineTool({
		name: "config",
		description:
			`Reads an MCP server (${SERVER_FROM}): its status, last problem, tools, alias and how it is reached. A server ` +
			"still connecting the first time is waited for a few seconds.",
		parameters: obj({ server: Server }),
		structuredOutputSchema: ServerInfo,
		replay: "safe",
		execute: async ({ server }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(McpServerKind, server, "read", ctx);
					const status = await settledStatus(ref.status, ctx);
					return {
						name: ref.name.value,
						alias: ref.alias.value,
						status: status.kind,
						problem: problemText(status),
						tools: ref.tools.value.map((tool) => tool.name),
						transport: withTicks(ref, "configure")?.transport.value ?? null,
						sourced: ref.source.value !== null,
					};
				}, context),
			),
	});
}

/** The last problem of `status` in English words, its details after them; `null` while there is none. */
function problemText(status: McpStatus): string | null {
	if (status.kind === "connected" || status.problem === null) return null;
	const { message, details } = status.problem;
	// A problem's message is the mcp plugin's own (`connection.ts`, `problems.ts`); another's shows its key.
	const words = message.namespace === messages.namespace ? messages.in(undefined).render(message) : message.key;
	return details === "" ? words : `${words} (${details})`;
}

/** `configure`: how a server is reached and its alias, each only when given. */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes an MCP server you may configure (${SERVER_FROM}; Admin): \`transport\` (whole: another address or ` +
			"client ID, also `oauth` left out, drops its sign-in and its app's client secret) and " +
			'`alias` (its tools\' prefix; `""` uses its name), each only when given. ' +
			`${TRANSPORT_NOTE} A server kept from an mcp.json file (its address is the file's) or signed in through a ` +
			"sign-in source (`sourced`) refuses `transport`; its alias still changes. Answers `{}`.",
		parameters: obj({ server: Server, transport: opt(McpTransportInput), alias: opt(McpAlias) }),
		structuredOutputSchema: obj({}),
		execute: async ({ server, transport, alias }, _api, context) => {
			await chord(async (ctx) => {
				const ref = await getThingWith(McpServerKind, server, "configure", ctx);
				if (transport !== undefined) await ref.setTransport({ transport }, ctx);
				if (alias !== undefined) await ref.setAlias({ alias }, ctx);
			}, context);
			return answered({});
		},
	});
}

/** `reconnect`: a server's connection started over. */
function reconnect() {
	return defineTool({
		name: "reconnect",
		description: `Starts the connection of an MCP server you may configure (${SERVER_FROM}) over. Answers \`{}\`.`,
		parameters: obj({ server: Server }),
		structuredOutputSchema: obj({}),
		execute: async ({ server }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(McpServerKind, server, "configure", ctx)).reconnect(ctx),
				context,
			);
			return answered({});
		},
	});
}

/** `ask_sign_in`: a person asked, in this session, to sign in at a server that asks for a sign-in. */
function askSignIn(here: SessionObjects["here"]) {
	return defineTool({
		name: "ask-sign-in",
		description:
			`Asks the people of this session to sign in at an MCP server (${SERVER_FROM}) whose status is \`signIn\` ` +
			"(one still connecting the first time is waited for a few seconds): its Sign in button shows in this " +
			"conversation and their Inbox. Refused for a server signed in through a sign-in source (`sourced`). Returns " +
			"`{ request, status }` at once. This conversation gets a notice when " +
			`the request settles. ${agentTool(Workspace.name, "requests")} reads its status. ${CHECK_CONNECTION}`,
		parameters: obj({
			server: Server,
			why: described(str({ min: 1, max: 4000 }), "What you need the server for, so a person can judge it."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ server, why }, _api, context) => {
			const workspace = await chord(async (ctx) => {
				const ref = await getThingWith(McpServerKind, server, "read", ctx);
				if (ref.source.value !== null)
					throw invalid("args", `mcp: MCP server ${server} is signed in through its sign-in source, not here`);
				const status = await settledStatus(ref.status, ctx);
				if (!asksSignIn(status))
					throw invalid(
						"args",
						`mcp: MCP server ${server} doesn't ask for a sign-in (its status is ${status.kind}); ` +
							"read it again once it says signIn",
					);
				return heldAt(server, here.info.value.workspace, ctx);
			}, context);
			return answered(await raiseAsAgents(McpSignInRequest, { input: { server, workspace }, why }, context));
		},
	});
}

/**
 * How long a tool waits for a server's first connect to end: a server the agents hold nowhere connects only while the
 * tool's call holds it, so without a wait its status would read `connecting` at every call.
 */
const FIRST_CONNECT_MS = 10_000;

/** `status` once its first connect ended, waiting at most `FIRST_CONNECT_MS` under `ctx`; as it is then otherwise. */
async function settledStatus(status: NativeWatchable<McpStatus>, ctx: Ctx<PiRoamPrincipal>): Promise<McpStatus> {
	if (!firstConnect(status.value)) return status.value;
	try {
		return await until(
			status,
			(now) => !firstConnect(now),
			withAbortSignal(AbortSignal.timeout(FIRST_CONNECT_MS), ctx),
		);
	} catch {
		// The call's own end (Stop) is the call's; the bound running out answers the status as it is (as `worker.ts`'s
		// `settled` does).
		ctx.abortSignal?.throwIfAborted();
		return status.value;
	}
}

/**
 * Where the people asked hold `server`: the session (`session`), where it lives in or comes down to it, else its place
 * (`ThingPlace`): the form holds it there as the person.
 */
async function heldAt(server: McpServerId, session: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<WorkspaceId> {
	try {
		await ctx.get(McpServerKind.contract, { workspace: session, thing: server });
		return session;
	} catch (error) {
		if (!isNotGiven(error)) throw error;
	}
	return (await ctx.get(ThingPlace, { thing: server })).workspace.value;
}

/** Whether `error` is the things layer's no-access denial (`forbidden` with its message `notGiven`). */
function isNotGiven(error: unknown): boolean {
	if (!isChordError(error) || error.code !== "forbidden") return false;
	// A denial's details carry the message the person sees (Chord's `deny`): a trust boundary of the wire's error.
	const message = (error.details as { readonly message?: MessageData } | undefined)?.message;
	return message?.namespace === thingsMessages.namespace && message.key === "notGiven";
}
