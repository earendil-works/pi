// The agents' ask for a person's sign-in at an MCP server (`pi.mcp.sign-in`): agents make and configure servers but
// never sign in, so a server that asks for one ("Needs you to sign in") waits for a person. The agents raise this
// request from their session (`ask_sign_in`); its card in the asking conversation and in the Inbox draws the server's
// Sign in row (`sign-in-form.tsx`). The form waits for a connection before answering. The empty answer acknowledges
// the request, so agents must read the server again to check its status. People at Editor of the session answer it: they
// are the ones in the conversation that needs the server, and the agents may have no role where it lives (one coming
// down from Global), so asking there could fail. The form signs in through the server's own Edit, held as the person
// where the agents reached it (`workspace`: the session, else its place), so the request grants nothing by itself and
// someone without Edit there sees that they can't sign in.

import { editor, obj, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { McpServerId } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/** A sign-in ask: the server, and the place it lives in (where the form holds it). */
export const McpSignInRequest = mcpPlugin.request("sign-in", {
	version: 1,
	input: obj({ server: McpServerId, workspace: WorkspaceId }),
	answer: obj({}),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: editor },
	describe: ({ server }) => `Sign in to MCP server ${server}`,
	waiting: "Waiting for a person to sign in",
});
