// The control plugin on the server: the owner's control of the server. As commands `p4` runs over the data directory's
// socket (`ServerCommands`, the owner's alone): `stop` stops the server (as `SIGTERM` does: `p4 stop`; its answer may
// not arrive); `apply` runs the base's one apply path (build the changed plugins and roll them out: the server, the
// running workers, the page) and answers its record with the lines `p4 apply` prints. On the page, for the owner:
// `pi.control.plugins`, the live view of plugins with its own `apply()` (`plugins-object.ts`). For a session's agents
// that hold Work on This device: `pi.control.agent-plugins`, their apply and restart (`agent-plugins.ts`), which the
// plugin's worker tools call.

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
