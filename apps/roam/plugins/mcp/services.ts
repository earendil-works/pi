// The services whose MCP server signs in only an app registered beforehand, and what a person's setup of one needs:
// data only (another service is another entry here, with its own steps' texts in `messages.ts`). The page walks a
// person through creating the app (`service-setup.tsx`); the server signs in to the service as its entry says
// (`clientSettings`).

/**
 * Slack: the app its MCP server asks for, whole, as an app manifest (https://docs.slack.dev/reference/app-manifest).
 * - `redirect_urls`: without a port and a path Slack takes any of both on that host, so the app fits every return port;
 *   Slack tells the two hosts apart (https://docs.slack.dev/ai/slack-mcp-server/connect-to-harnesses).
 * - `pkce_enabled`: a public client, no secret; it can't be turned off again without Slack.
 * - The user scopes only read: with a writing one, agents could post as the person without a confirmation.
 */
const SLACK_MANIFEST = {
	display_information: { name: "Pi Roam" },
	oauth_config: {
		redirect_urls: ["http://127.0.0.1", "http://localhost"],
		scopes: {
			user: [
				"search:read.public",
				"search:read.private",
				"search:read.im",
				"search:read.mpim",
				"search:read.users",
				"channels:read",
				"groups:read",
				"channels:history",
				"groups:history",
				"im:history",
				"mpim:history",
				"users:read",
			],
		},
		pkce_enabled: true,
	},
	settings: {
		org_deploy_enabled: false,
		socket_mode_enabled: false,
		token_rotation_enabled: true,
		is_mcp_enabled: true,
	},
} as const;

const SLACK = {
	id: "slack",
	name: "Slack",
	/** The host that says an address is this service's. */
	host: "mcp.slack.com",
	/** The one protocol it answers on. */
	protocol: "https:",
	/** The address a person who picks the service gets. */
	url: "https://mcp.slack.com/mcp",
	/** Opens the service with the whole app filled in. */
	createUrl: `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(SLACK_MANIFEST))}`,
	/**
	 * The return address, its port added at the sign-in: Slack promises refreshes without a secret for `localhost` alone
	 * (https://docs.slack.dev/authentication/using-pkce).
	 */
	callbackUrl: "http://localhost/callback",
	/**
	 * The scopes a sign-in asks for. Slack grants what is asked, not what the app lists, and its server advertises the
	 * writing ones too, which a client asks for unless told otherwise.
	 */
	scopes: SLACK_MANIFEST.oauth_config.scopes.user,
	/**
	 * The service's own codes for a refused refresh, beside OAuth's: the client ID or secret is wrong (`client`), or it
	 * may answer otherwise the next time (`passing`); any other ends the sign-in
	 * (https://docs.slack.dev/reference/methods/oauth.v2.user.access).
	 */
	refusals: {
		client: ["bad_client_secret", "invalid_client_id"],
		passing: [
			"accesslimited",
			"fatal_error",
			"internal_error",
			"ratelimited",
			"request_timeout",
			"service_unavailable",
			"team_added_to_org",
		],
	},
	/** The steps' texts (`messages.ts`). */
	texts: {
		create: "slackCreate",
		why: "slackWhy",
		createStep: "slackCreateStep",
		clientIdStep: "slackClientIdStep",
		signInStep: "slackSignInStep",
		access: "slackAccess",
	},
} as const;

/** The services (see the file's head). */
export const SERVICES = [SLACK] as const;

/** A service whose MCP server signs in only an app registered beforehand (see the file's head). */
export type Service = (typeof SERVICES)[number];

/** Whether address `url` is a service's, but not over the protocol it answers on. */
export function wrongProtocol(url: string): boolean {
	const service = serviceOf(url);
	return service !== undefined && new URL(url).protocol !== service.protocol;
}

/** The service at address `url`, by its host (`undefined`: none of these, or no address). */
export function serviceOf(url: string): Service | undefined {
	if (!URL.canParse(url)) return undefined;
	const { hostname } = new URL(url);
	return SERVICES.find(({ host }) => host === hostname);
}
