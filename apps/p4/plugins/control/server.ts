// The control plugin on the server: the owner's control of the server, as commands `p4` runs over the data
// directory's socket (`ServerCommands`, the owner's alone). `stop` stops the server (as `SIGTERM` does: `p4 stop`; its
// answer may not arrive); `apply` builds the changed plugins and rolls them out, the server first, then the running
// workers (`p4 apply`), and answers each host's outcome for programs (`steps`, `stopped`), the base files that need a
// restart (`restartNeeded`, `comparison`), and the lines `p4 apply` prints.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { applyAnswer } from "./answer.ts";

export default defineFacet((host) => {
	// One object per command: an object contributes one value to a registry.
	contribute(host, "control.stop", (self) => {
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
	contribute(host, "control.apply", (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "apply",
			run: async (ctx) => applyAnswer(await runtime.value.apply(ctx)),
		});
	});
});
