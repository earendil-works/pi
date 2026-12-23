// What Pi tells pi-mcp of an MCP server's sign-in (`clientSettings`): the client it signs in and refreshes as, the secret
// of the person's own read from Secrets, with what its service's entry adds (`services.ts`).

import type { Context, Reference } from "@earendil-works/pi-roam/v1";
import type { createMcpAuthProvider } from "@earendil-works/pi-roam/v1/server";
import { type Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { McpServerId } from "./contract.ts";
import { serviceOf } from "./services.ts";
import type { StoredServer } from "./store.ts";

/** pi-mcp's OAuth settings of one server. */
export type ClientSettings = ReturnType<Parameters<typeof createMcpAuthProvider>[0]["settings"]>;

/**
 * The client pi-mcp signs in to `server` and refreshes with, as its document says now: the person's own, its secret
 * (if it has one) read from Secrets, with the return address and the scopes its service's entry names (`services.ts`);
 * none of the person's own, so Pi identifies itself.
 */
export async function clientSettings(
	secrets: Reference<typeof Secrets>,
	server: McpServerId,
	{ transport, clientSecretToken }: Pick<StoredServer, "transport" | "clientSecretToken">,
	context: Context,
): Promise<ClientSettings> {
	if (transport?.kind !== "http" || transport.oauth === undefined) return {};
	const service = serviceOf(transport.url);
	const client: ClientSettings = {
		...transport.oauth,
		...(service === undefined ? {} : { callbackUrl: service.callbackUrl, scope: service.scopes.join(" ") }),
	};
	if (clientSecretToken === "") return client;
	const secret = await withSecret(
		secrets,
		{ thing: server, token: clientSecretToken },
		(bytes) => new TextDecoder().decode(bytes),
		context,
	);
	return { ...client, clientSecret: secret };
}
