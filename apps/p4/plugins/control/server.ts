// The control plugin on the server: the owner's control of the server.
// Its `ServerCommands` are the owner's alone, over the data directory's socket; `stop`'s answer may not arrive.
// `pi.control.agent-plugins` is only for a session's agents that hold Work on This device.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { serveAgentPlugins } from "./agent-plugins.ts";
import { applyAnswer } from "./answer.ts";
import { controlPlugin } from "./plugin.ts";
import { servePluginsObject } from "./plugins-object.ts";

export default defineFacet((host) => {
	// One object per command: an object contributes one value to a registry.
	contribute(host, controlPlugin.id("stop"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "stop",
			run: async () => {
				// The close may end the socket before this answer reaches the caller: `p4 stop` waits for the server to be
				// gone, never for the answer.
				runtime.value.stop();
				return "stopping";
			},
		});
	});
	contribute(host, controlPlugin.id("apply"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "apply",
			run: async (ctx) => applyAnswer((await runtime.value.apply(ctx)).record, "p4 restart"),
		});
	});
	servePluginsObject(host);
	serveAgentPlugins(host);
});
