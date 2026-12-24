/**
 * Source of the published `mcp.json` schema (https://pi.dev/schemas/mcp.schema.json).
 *
 * The shared `mcpServers` fields come from pi-mcp's `config-schema`, the owner of that shape. This
 * file re-annotates some of them with pi's behavior (`${NAME}` and `!cmd` values, the session working
 * directory, pi's OAuth defaults) while keeping pi-mcp's validation keywords, adds pi's fields
 * (`exposure`, `toolExposure`, `auth`, `autoEnableCodemode`, project overrides), and assembles the
 * published document. pi's configuration types (`mcp-servers.ts`) derive from it. Runtime validation
 * stays in `mcp-servers.ts` and pi-mcp, which keep unknown fields for forward compatibility; the
 * published schema rejects them so editors flag mistyped keys. `test/config-schemas.test.ts` pins
 * agreement with the runtime validators. Known, intentional differences:
 *
 * - Cross-field rules stay prose in descriptions: bare override entries and `auth` being limited to
 *   one file, `auth` requiring https except on loopback hosts, `cimd` restrictions, and matching
 *   `callbackPort` and `callbackUrl` ports.
 * - URL patterns approximate the runtime's WHATWG URL parser: they accept canonical spellings only
 *   (lowercase scheme and loopback host, `//`, no whitespace), so `HTTPS://`, `http:host` or
 *   `http://LOCALHOST/cb` are flagged though they load, and they do not catch every malformed URL
 *   (such as an out-of-range port) that the runtime rejects.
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
	obj,
	opt,
	type Schema,
	type Static,
	str,
	union,
	unsafe,
} from "@earendil-works/pi-schema";
import { Type } from "typebox";
import { MCP_EXPOSURE_ALIASES, MCP_EXPOSURES, type McpExposure } from "./mcp-servers.ts";

// A record over McpExposure, so a new exposure does not compile without its description.
const EXPOSURE_DESCRIPTIONS: Readonly<Record<McpExposure, string>> = {
	codemode: "Callable from codemode scripts, but not declared to the model (default).",
	deferred: "Not declared to the model until tool_search loads it; then called directly.",
	direct: "Declared to the model like a built-in tool.",
	hidden: "Registered but unreachable.",
};

function mcpExposure(options: Annotations<string>) {
	return union(
		[
			...MCP_EXPOSURES.map((exposure) => lit(exposure, { description: EXPOSURE_DESCRIPTIONS[exposure] })),
			...Object.entries(MCP_EXPOSURE_ALIASES).map(([alias, exposure]) =>
				lit(alias, { deprecated: true, description: `Alias for "${exposure}".` }),
			),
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
				'the first match wins. hidden removes tools, so "exposure": "hidden" with overrides for a few ' +
				"tools exposes only those.",
		}),
	);
}

/** A shared field of pi-mcp with pi's annotations; its validation keywords stay pi-mcp's. */
function annotated<T>(schema: Schema<T>, annotations: Annotations<T>): Schema<T> {
	return { ...schema, ...annotations };
}

function sharedServerFields() {
	return {
		...mcpServerBaseProperties,
		description: opt(
			annotated(mcpServerBaseProperties.description.schema, {
				description:
					"What the server offers, in a sentence. Lists the server in the system prompt, ranks its tools " +
					"in tool search, and is returned by codemode's describeNamespace().",
			}),
		),
		timeout: opt(
			annotated(mcpServerBaseProperties.timeout.schema, {
				default: 60,
				description: "Per-request timeout in seconds. Progress notifications from the server reset it.",
			}),
		),
		exposure: opt(mcpExposure({ description: "How the server's tools reach the model.", default: "codemode" })),
		toolExposure: toolExposureField(),
	};
}

const mcpOAuthJson = obj(
	{
		...mcpOAuthProperties,
		clientId: opt(
			annotated(mcpOAuthProperties.clientId.schema, {
				description:
					"Pre-registered client id. May reference environment variables (${NAME}) or run a command " +
					"(!cmd). Without it, the application registers a client with the authorization server.",
			}),
		),
		clientSecret: opt(
			annotated(mcpOAuthProperties.clientSecret.schema, {
				description: "May reference environment variables (${NAME}) or run a command (!cmd).",
			}),
		),
		clientName: opt(
			annotated(mcpOAuthProperties.clientName.schema, {
				description:
					"client_name sent with dynamic client registration, for servers that only accept known clients. " +
					"Default: pi.",
			}),
		),
		clientRegistration: opt(
			annotated(mcpOAuthProperties.clientRegistration.schema, {
				description:
					"How pi identifies itself without clientId. auto (default): pi's Client ID Metadata Document on " +
					"pi.dev when the authorization server supports it, otherwise dynamic client registration; with " +
					"clientName or a callbackUrl other than /callback on localhost or 127.0.0.1, always dynamic " +
					"client registration. dcr: always dynamic client registration. cimd: always the document; " +
					"cannot be combined with clientId or clientName, and callbackUrl must be /callback on " +
					"localhost or 127.0.0.1.",
			}),
		),
	},
	{ description: "OAuth client settings for servers that do not support dynamic client registration." },
);

const mcpStdioServerJson = obj(
	{
		...mcpStdioServerProperties,
		command: annotated(mcpStdioServerProperties.command, {
			description:
				"One executable, not a shell command string; its arguments go in args. A leading ~/ names the " +
				"home directory.",
		}),
		env: opt(
			annotated(mcpStdioServerProperties.env.schema, {
				description:
					"Added to the server's environment. Values may reference environment variables (${NAME}) or " +
					"run a command (!cmd).",
			}),
		),
		cwd: opt(
			annotated(mcpStdioServerProperties.cwd.schema, {
				description: "Relative paths resolve against the session working directory.",
			}),
		),
		...sharedServerFields(),
	},
	{ description: "A server started as a local program that speaks MCP over stdin and stdout." },
);

const mcpHttpServerJson = obj(
	{
		...mcpHttpServerProperties,
		headers: opt(
			annotated(mcpHttpServerProperties.headers.schema, {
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

/** The schema's type of a stdio server entry; `mcp-servers.ts` narrows its exposures to validated values. */
export type McpStdioServerEntry = Static<typeof mcpStdioServerJson>;

/** The schema's type of an HTTP server entry; `mcp-servers.ts` narrows its exposures to validated values. */
export type McpHttpServerEntry = Static<typeof mcpHttpServerJson>;

/** OAuth client settings for servers that do not support dynamic client registration. */
export type McpOAuthConfig = Static<typeof mcpOAuthJson>;

// For scripts/generate-schemas.ts, which takes TypeBox schemas: the same JSON.
export const McpExposureSchema = Type.Unsafe(mcpExposureJson);
export const McpOAuthSchema = Type.Unsafe(mcpOAuthJson);
export const McpConfigSchema = Type.Unsafe(mcpConfigJson);
