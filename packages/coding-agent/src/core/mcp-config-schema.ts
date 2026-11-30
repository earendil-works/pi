/**
 * Source of the published `mcp.json` schema (https://pi.dev/schemas/mcp.schema.json).
 *
 * The shared `mcpServers` fields come from pi-mcp's `config-schema`, the owner of that shape. This
 * file re-annotates them with pi's behavior (`${NAME}` and `!cmd` values, the session working
 * directory, pi's OAuth defaults), adds pi's fields (`exposure`, `toolExposure`, `auth`,
 * `autoEnableCodemode`, project overrides), and assembles the published document. Runtime validation
 * stays in `mcp-servers.ts` and pi-mcp, which keep unknown fields for forward compatibility; the
 * published schema rejects them so editors flag mistyped keys. `test/config-schemas.test.ts` pins
 * agreement with the runtime validators and, at compile time, with the runtime configuration types.
 * Known, intentional differences:
 *
 * - Cross-field rules stay prose in descriptions: bare override entries and `auth` being limited to
 *   one file, `auth` requiring https except on loopback hosts, `cimd` restrictions, and matching
 *   `callbackPort` and `callbackUrl` ports.
 * - URL patterns require the canonical lowercase scheme; the runtime's WHATWG URL parser also
 *   accepts spellings like `HTTPS://`.
 * - An entry with both `url` and `command` is flagged, although the runtime connects it over HTTP
 *   and keeps `command` as an unknown field.
 * - Server names that differ only in `-` and `_` collide at load time, which a schema cannot see.
 */

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: descriptions name the literal ${NAME} value syntax.

import {
	mcpHttpServerProperties,
	mcpOAuthProperties,
	mcpServerBaseProperties,
	mcpStdioServerProperties,
} from "@earendil-works/pi-mcp/config-schema";
import {
	type Annotations,
	bool,
	lit,
	map,
	num,
	obj,
	opt,
	type Static,
	str,
	union,
	unsafe,
} from "@earendil-works/pi-schema";
import { Type } from "typebox";

type McpExposureValue = "codemode" | "deferred" | "direct" | "hidden" | "codemode-deferred";

function mcpExposure(options: Annotations<McpExposureValue>) {
	return union(
		[
			lit("codemode", {
				description: "Callable from codemode scripts, but not declared to the model (default).",
			}),
			lit("deferred", {
				description: "Not declared to the model until tool_search loads it; then called directly.",
			}),
			lit("direct", { description: "Declared to the model like a built-in tool." }),
			lit("hidden", { description: "Registered but unreachable." }),
			lit("codemode-deferred", { deprecated: true, description: 'Alias for "codemode".' }),
		],
		options,
	);
}

const mcpExposureJson = mcpExposure({ description: "How tools reach the model." });

function toolExposureField() {
	return opt(
		map(mcpExposureJson, {
			description:
				"Exposure of single tools, overriding `exposure`. Keys are tool names as the server offers them, " +
				"or patterns where `*` matches any characters. An exact name wins over patterns; among patterns, " +
				"the first match wins.",
		}),
	);
}

function sharedServerFields() {
	return {
		...mcpServerBaseProperties,
		description: opt(
			str({
				description:
					"What the server offers, in a sentence. Lists the server in the system prompt, ranks its tools " +
					"in tool search, and is returned by codemode's describeNamespace().",
			}),
		),
		timeout: opt(
			num({
				exclusiveMinimum: 0,
				default: 60,
				description: "Per-request timeout in seconds. Progress notifications from the server reset it.",
			}),
		),
		protocol: opt(
			union(
				[
					lit("auto", {
						description: "initialize, and MCP 2026-07-28 (stateless) only for servers that reject it (default).",
					}),
					lit("2026-07-28", {
						description: "Only the stateless revision, also for servers that speak both.",
					}),
				],
				{ description: "MCP protocol revision to use.", default: "auto" },
			),
		),
		exposure: opt(mcpExposure({ description: "How the server's tools reach the model.", default: "codemode" })),
		toolExposure: toolExposureField(),
	};
}

const mcpOAuthJson = obj(
	{
		...mcpOAuthProperties,
		clientSecret: opt(str({ description: "May reference environment variables (${NAME}) or run a command (!cmd)." })),
		clientName: opt(
			str({
				pattern: "\\S",
				description: "client_name sent with dynamic client registration. Default: pi.",
			}),
		),
		clientRegistration: opt(
			union(
				[
					lit("auto", {
						description:
							"The Client ID Metadata Document when the authorization server supports it, otherwise " +
							"dynamic client registration; with clientName or a callbackUrl other than /callback on " +
							"localhost or 127.0.0.1, always dynamic client registration (default).",
					}),
					lit("dcr", { description: "Always dynamic client registration." }),
					lit("cimd", {
						description:
							"Always the Client ID Metadata Document; sign-in fails without support. Cannot be combined " +
							"with clientId or clientName, and callbackUrl must be /callback on localhost or 127.0.0.1.",
					}),
				],
				{ description: "How pi identifies itself without clientId." },
			),
		),
	},
	{ description: "OAuth client settings for servers that do not support dynamic client registration." },
);

const mcpStdioServerJson = obj(
	{
		...mcpStdioServerProperties,
		command: str({
			description:
				"One executable, not a shell command string; its arguments go in args. A leading ~/ names the " +
				"home directory.",
		}),
		env: opt(
			map(str(), {
				description:
					"Added to the server's environment. Values may reference environment variables (${NAME}) or " +
					"run a command (!cmd).",
			}),
		),
		cwd: opt(str({ description: "Relative paths resolve against the session working directory." })),
		...sharedServerFields(),
	},
	{ description: "A server started as a local program that speaks MCP over stdin and stdout." },
);

const mcpHttpServerJson = obj(
	{
		...mcpHttpServerProperties,
		headers: opt(
			map(str(), {
				description:
					"Sent with every request. Values may reference environment variables (${NAME}) or run a " +
					"command (!cmd).",
			}),
		),
		oauth: opt(mcpOAuthJson),
		auth: opt(
			obj(
				{ provider: str({ minLength: 1, description: "A provider name, as used with /login." }) },
				{
					description:
						"Send the credential of a pi provider instead of using OAuth. Allowed only in the user-level " +
						"mcp.json, and requires an https url except on loopback hosts, since the credential is sent " +
						"to url.",
				},
			),
		),
		...sharedServerFields(),
	},
	{ description: "A server reached over streamable HTTP." },
);

const mcpServerOverrideJson = obj(
	{
		enabled: opt(bool({ description: "Overrides the user-level server's enabled state." })),
		exposure: opt(mcpExposure({ description: "Overrides the user-level server's exposure." })),
		toolExposure: toolExposureField(),
	},
	{
		description:
			"A project entry without command, url, or type: overrides only enabled, exposure, and toolExposure of " +
			"the user-level server with the same name and keeps the rest. Only valid in a project mcp.json.",
	},
);

const mcpServerEntryJson = union([mcpStdioServerJson, mcpHttpServerJson, mcpServerOverrideJson]);

// pi-schema has no builder for pattern-keyed records; the shape is asserted and pinned by the tests.
const mcpServersJson = unsafe<Record<string, Static<typeof mcpServerEntryJson>>>({
	type: "object",
	patternProperties: { "^[A-Za-z0-9_-]+$": mcpServerEntryJson },
	additionalProperties: false,
	description:
		"Servers by name. Names may contain only letters, digits, _, and -; names that differ only in - and _ " +
		"count as the same server.",
});

const mcpConfigJson = obj(
	{
		$schema: opt(str()),
		mcpServers: opt(mcpServersJson),
		autoEnableCodemode: opt(
			bool({
				default: true,
				description:
					"Activate the codemode tool when a server with codemode exposure connects. A project value " +
					"overrides the user-level one.",
			}),
		),
	},
	{
		title: "Pi MCP Servers",
		description: "MCP server configuration for the pi coding agent (mcp.json).",
	},
);

// Typed for TypeBox (`Static`, `Compile`), like pi-ai's schemas in pi-ai-schemas.ts: the same JSON.
export const McpExposureSchema = Type.Unsafe<Static<typeof mcpExposureJson>>(mcpExposureJson);
export const McpOAuthSchema = Type.Unsafe<Static<typeof mcpOAuthJson>>(mcpOAuthJson);
export const McpStdioServerSchema = Type.Unsafe<Static<typeof mcpStdioServerJson>>(mcpStdioServerJson);
export const McpHttpServerSchema = Type.Unsafe<Static<typeof mcpHttpServerJson>>(mcpHttpServerJson);
export const McpConfigSchema = Type.Unsafe<Static<typeof mcpConfigJson>>(mcpConfigJson);
