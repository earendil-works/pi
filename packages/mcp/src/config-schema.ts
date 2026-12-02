/**
 * The shared `mcpServers` shape as a JSON Schema (pi-schema builders): the source of this package's
 * configuration types (`Static`), and the parts an application composes into a published schema for
 * its own config file, as pi does for `mcp.json`.
 *
 * `validateMcpServerConfig` in `config.ts` stays the trust boundary: it keeps unknown fields for the
 * application and enforces the cross-field rules a schema cannot express (transport selection, port
 * agreement, `cimd` restrictions). The assembled entry schemas are closed, which published schemas
 * want so editors flag mistyped keys; an application that adds fields of its own spreads the
 * property maps into its own objects. Their optional fields are pi-schema `opt()` values, which
 * `obj()` recognizes by class, so the application must use the same `@earendil-works/pi-schema`
 * copy as this package.
 */

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: descriptions name the literal ${NAME} value syntax.

import {
	arr,
	bool,
	int,
	lit,
	map,
	num,
	obj,
	opt,
	type Properties,
	type Static,
	str,
	union,
} from "@earendil-works/pi-schema";
import { STATELESS_PROTOCOL_VERSION } from "./protocol/types.ts";

const LOOPBACK_URL = "(localhost|127\\.0\\.0\\.1|\\[::1\\])";

/** Fields every server entry may have. */
export const mcpServerBaseProperties = {
	description: opt(str({ description: "What the server offers, in a sentence." })),
	enabled: opt(bool({ description: "Set to false to keep the entry without connecting.", default: true })),
	timeout: opt(num({ exclusiveMinimum: 0, description: "Per-request timeout in seconds." })),
	protocol: opt(
		union(
			[
				lit("auto", {
					description: "initialize, and the stateless revision only for servers that reject it (default).",
				}),
				lit(STATELESS_PROTOCOL_VERSION, {
					description: "Only the stateless revision, also for servers that speak both.",
				}),
			],
			{ description: "MCP protocol revision to use.", default: "auto" },
		),
	),
} satisfies Properties;

/** OAuth client settings for servers that do not support dynamic client registration. */
export const mcpOAuthProperties = {
	clientId: opt(
		str({
			description:
				"Pre-registered client id. Without it, the application registers a client with the authorization " +
				"server.",
		}),
	),
	clientSecret: opt(
		str({ description: "As configured; the application decides whether it may reference variables." }),
	),
	callbackPort: opt(
		int({
			minimum: 1,
			maximum: 65535,
			description:
				"Port of the loopback callback server, for clients registered with a fixed redirect URI. Without " +
				"callbackUrl, the redirect URI is http://127.0.0.1:<port>/callback.",
		}),
	),
	callbackUrl: opt(
		str({
			pattern: `^http://${LOOPBACK_URL}(:[0-9]+)?(/[^?#]*)?$`,
			description:
				"Redirect URI registered for clientId: an http URI on localhost, 127.0.0.1, or [::1] without " +
				"query or fragment. Without a port, the callback server listens on callbackPort or a free port, " +
				"which is added to the URI; when both name a port, they must match.",
		}),
	),
	scope: opt(
		str({ description: "Scopes to request, separated by spaces. Default: the scopes the server advertises." }),
	),
	clientName: opt(
		str({
			pattern: "\\S",
			description: "client_name sent with dynamic client registration. Default: the application's name.",
		}),
	),
	clientRegistration: opt(
		union(
			[
				lit("auto", {
					description:
						"The application's Client ID Metadata Document when the authorization server supports them " +
						"for public clients, otherwise dynamic client registration (default).",
				}),
				lit("dcr", { description: "Always dynamic client registration." }),
				lit("cimd", {
					description:
						"Always the Client ID Metadata Document; sign-in fails without support. Cannot be combined " +
						"with clientId or clientName.",
				}),
			],
			{ description: "How the application identifies itself without clientId." },
		),
	),
	authServerMetadataUrl: opt(
		str({
			pattern: `^(https://\\S|http://${LOOPBACK_URL}([:/]|$))`,
			description:
				"Authorization server metadata document (RFC 8414 or OpenID Connect discovery) to use instead of " +
				"discovery through the server, for servers that advertise a wrong authorization server or none. " +
				"The document is trusted as configured. Must use https, except on loopback hosts.",
		}),
	),
} satisfies Properties;

export const McpOAuthSchema = obj(mcpOAuthProperties, {
	description: "OAuth client settings for servers that do not support dynamic client registration.",
});

/** Fields of a server started as a local program that speaks MCP over stdin and stdout. */
export const mcpStdioServerProperties = {
	type: opt(lit("stdio")),
	command: str({ description: "One executable, not a shell command string; its arguments go in args." }),
	args: opt(arr(str(), { description: "Arguments passed to command." })),
	env: opt(
		map(str(), {
			description:
				"Added to the environment. The application decides whether values may reference variables " + "(${NAME}).",
		}),
	),
	cwd: opt(str({ description: "The application decides what relative paths resolve against." })),
} satisfies Properties;

/** Fields of a server reached over Streamable HTTP. */
export const mcpHttpServerProperties = {
	type: opt(union([lit("http"), lit("streamable-http")])),
	url: str({
		pattern: "^https?://\\S",
		description: "Streamable HTTP endpoint. The legacy SSE transport is not supported.",
	}),
	headers: opt(
		map(str(), {
			description: "Sent with every request. The application decides whether values may reference variables.",
		}),
	),
	oauth: opt(McpOAuthSchema),
} satisfies Properties;

export const McpStdioServerSchema = obj(
	{ ...mcpStdioServerProperties, ...mcpServerBaseProperties },
	{ description: "A server started as a local program that speaks MCP over stdin and stdout." },
);

export const McpHttpServerSchema = obj(
	{ ...mcpHttpServerProperties, ...mcpServerBaseProperties },
	{ description: "A server reached over Streamable HTTP." },
);

/** OAuth client settings for servers that do not support dynamic client registration. */
export type McpOAuthConfig = Static<typeof McpOAuthSchema>;

/** A server started as a local program that speaks MCP over stdin and stdout. */
export type McpStdioServerConfig = Static<typeof McpStdioServerSchema>;

/** A server reached over Streamable HTTP. */
export type McpHttpServerConfig = Static<typeof McpHttpServerSchema>;

/** One entry of the `mcpServers` shape: a stdio or a Streamable HTTP server. */
export type McpServerConfig = McpStdioServerConfig | McpHttpServerConfig;
