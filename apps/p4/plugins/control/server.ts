// The control plugin on the server: the owner's control of the server.
// Its `ServerCommands` are the owner's alone, over the data directory's socket (`stop`, `apply`, `config`,
// `config-check`, `plugin-switch`, `plugin-list`, the plugin sources' and `plugin-new`); `stop`'s answer may not arrive.
// `pi.control.agent-plugins` is only for a session's agents that hold Work on This device. The plugin tools kind's
// switches are the harness's (`serveToolSwitches`).

import { contribute, defineFacet, SwitchRequest } from "@earendil-works/p4/v1";
import { switchesValue } from "@earendil-works/p4/v1/harness";
import { checkValue, ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { serveToolSwitches } from "@earendil-works/p4/v1/server/harness";
import { serveAgentPlugins } from "./agent-plugins.ts";
import { applyAnswer, configAnswer, type SwitchHints, switchAnswer } from "./answer.ts";
import { PLUGIN_SWITCHES, PluginToolsKind } from "./contract.ts";
import { serveNewPluginCommand } from "./new-plugin.ts";
import { controlPlugin } from "./plugin.ts";
import { pluginList, switchedAnswer } from "./plugin-list.ts";
import { namedBy } from "./plugin-names.ts";
import { servePluginsObject } from "./plugins-object.ts";
import { serveSourceCommands } from "./source-commands.ts";
import { SourcesObject, serveSourcesObject } from "./sources-object.ts";
import { serveSourcesStore } from "./sources-store.ts";

/**
 * What `pi-roam plugin on|off` says to change in the command a refusal answered: the names to add, or `--only`; never a
 * whole command, which would lose the caller's `--pi` or `--dir`. And what restarts.
 */
const COMMAND_HINTS: Omit<SwitchHints, "named"> = {
	also: (_named, more) => `add ${more.join(" ")} to the command`,
	alone: "add --only to the command",
	restartBy: "pi-roam restart",
};

/** The plugin tools' switches, a value per thing (`switchesValue`). */
const PluginSwitches = controlPlugin.thingValue(PluginToolsKind, "switches", switchesValue(PLUGIN_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, PluginToolsKind, PLUGIN_SWITCHES, PluginSwitches);
	// One object per command: an object contributes one value to a registry.
	contribute(host, controlPlugin.id("stop"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "stop",
			run: async () => {
				// The close may end the socket before this answer reaches the caller: `pi-roam stop` waits for the server
				// to be gone, never for the answer.
				runtime.value.stop();
				return "stopping";
			},
		});
	});
	contribute(host, controlPlugin.id("apply"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "apply",
			run: async (ctx) => {
				const before = runtime.value.plugins.rows();
				const { record } = await runtime.value.apply(ctx);
				return applyAnswer(record, "pi-roam restart", namedBy(runtime.value.plugins.rows(), before));
			},
		});
	});
	// The config report and its check (`pi-roam config`, `pi-roam config check`): never an error's text on the socket.
	contribute(host, controlPlugin.id("config"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "config",
			run: (ctx) =>
				configAnswer(async () => ({ files: await runtime.value.config.reports(ctx), checked: false }), ctx),
		});
	});
	contribute(host, controlPlugin.id("config-check"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "config-check",
			run: (ctx) => configAnswer(() => runtime.value.config.check(ctx), ctx),
		});
	});
	// `pi-roam plugin on|off` (args a `SwitchRequest`, checked: the socket is a trust boundary) and `pi-roam plugin
	// list`.
	contribute(host, controlPlugin.id("plugin-switch"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "plugin-switch",
			run: async (ctx, args) => {
				const problem = checkValue(SwitchRequest, args);
				if (problem !== undefined) return { ok: false, lines: [`pi-roam: not a switch: ${problem}`] };
				// Checked above.
				const request = args as SwitchRequest;
				const before = runtime.value.plugins.rows();
				const answer = await runtime.value.plugins.change({ kind: "switch", request }, ctx);
				const named = namedBy(runtime.value.plugins.rows(), before);
				return switchAnswer(request, await switchedAnswer(runtime.value, answer, ctx), { ...COMMAND_HINTS, named });
			},
		});
	});
	contribute(host, controlPlugin.id("plugin-list"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, { name: "plugin-list", run: (ctx) => pluginList(runtime.value, ctx) });
	});
	servePluginsObject(host);
	serveSourcesStore(host);
	serveSourcesObject(host);
	// The plugin sources' routines (the live reconcile, the update checks' schedule) run from the start, not once
	// something asks for the sources: the reference keeps their object live.
	contribute(host, controlPlugin.id("sources-run"), (self) => {
		self.get(SourcesObject, {});
	});
	serveSourceCommands(host);
	serveNewPluginCommand(host);
	serveAgentPlugins(host);
});
