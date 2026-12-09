// The mcp plugin on the server: the MCP server kind (`mcp-server.ts`) over its store (`store.ts`) and each server's
// connection (`connection.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveConnection } from "./connection.ts";
import { serveMcpServer } from "./mcp-server.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveConnection(host);
	serveMcpServer(host);
});
