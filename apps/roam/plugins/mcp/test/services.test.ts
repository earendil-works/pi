// The services whose MCP server signs in only an app registered beforehand (`services.ts`), found by their address's
// host alone; Slack's link opens its app page with the whole manifest, each field as Slack's reference has it, its
// scopes only reading; and what a sign-in there is given (`clientSettings`): those scopes and the return host, for no
// other server.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/pi-roam/v1";
import type { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { clientSettings } from "../client-settings.ts";
import { McpServerKind, type McpTransport } from "../contract.ts";
import { SERVICES, serviceOf, wrongProtocol } from "../services.ts";

const SLACK = SERVICES[0];

/** What a Slack sign-in may ask for: nothing that writes. */
const READING = [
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
];

describe("a service", () => {
	it("is found by its address's host alone, whatever the path and the case", () => {
		for (const url of ["https://mcp.slack.com/mcp", "https://MCP.slack.com", "https://mcp.slack.com/other?x=1"])
			assert.equal(serviceOf(url)?.id, "slack", url);
		for (const url of [
			"",
			"mcp.slack.com",
			"https://slack.com/mcp",
			"https://mcp.slack.com.example/mcp",
			"https://evil.example/mcp.slack.com",
			"https://mcp.slack.com@evil.example/mcp",
		])
			assert.equal(serviceOf(url), undefined, url);
		assert.equal(serviceOf(SLACK.url)?.id, SLACK.id, "its own address is it");
	});

	it("answers over https:// alone, any other server over both", () => {
		assert.ok(wrongProtocol("http://mcp.slack.com/mcp"));
		assert.ok(!wrongProtocol(SLACK.url));
		assert.ok(!wrongProtocol("http://mcp.acme.dev/mcp"));
	});

	it("Slack's link opens a new app with the whole manifest filled in", () => {
		const link = new URL(SLACK.createUrl);
		assert.equal(`${link.origin}${link.pathname}`, "https://api.slack.com/apps");
		assert.deepEqual([...link.searchParams.keys()], ["new_app", "manifest_json"]);
		assert.equal(link.searchParams.get("new_app"), "1");
		assert.deepEqual(JSON.parse(link.searchParams.get("manifest_json") ?? ""), {
			display_information: { name: "Pi Roam" },
			oauth_config: {
				redirect_urls: ["http://127.0.0.1", "http://localhost"],
				scopes: { user: READING },
				pkce_enabled: true,
			},
			settings: {
				org_deploy_enabled: false,
				socket_mode_enabled: false,
				token_rotation_enabled: true,
				is_mcp_enabled: true,
			},
		});
	});

	it("a sign-in at it asks for its scopes alone and returns to its host; one elsewhere is told neither", async () => {
		const server = ids.thing("s1", McpServerKind);
		const settings = (transport: McpTransport) =>
			// No secret is set, so none is read.
			clientSettings({} as Reference<typeof Secrets>, server, { transport, clientSecretToken: "" }, context);
		const oauth = { clientId: "1.2", callbackPort: 3118 };
		assert.deepEqual(await settings({ kind: "http", url: SLACK.url, oauth }), {
			...oauth,
			callbackUrl: "http://localhost/callback",
			scope: READING.join(" "),
		});
		assert.deepEqual(await settings({ kind: "http", url: "https://mcp.acme.dev/mcp", oauth }), oauth);
		assert.deepEqual(await settings({ kind: "http", url: SLACK.url }), {}, "as Pi: nothing to tell");
	});
});
