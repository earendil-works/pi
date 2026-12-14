// The mcp plugin's web facet: the MCP server's look (its title and icon, in a place's Settings, the add sheet and its
// Settings face; no view of its own), its Make form (`server-make.tsx`), its status line and Settings part
// (`server-settings.tsx`); the MCP files' look, its make form and Settings part (`files-settings.tsx`: the switches,
// and in a session the servers of `mcp.json` files with their status); and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DataObjectIcon, LanIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { McpServerKind } from "./contract.ts";
import { McpFilesKind } from "./files-kind.ts";
import { McpFilesMake, McpFilesSettings } from "./files-settings.tsx";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpServerMake } from "./server-make.tsx";
import { McpServerSettings, McpServerStatus } from "./server-settings.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: mcpPlugin.name, title: messages.message("plugin"), icon: LanIcon });
	thingPage(self, McpServerKind, {
		title: messages.message("kindTitle"),
		icon: LanIcon,
		views: [],
		configuration: true,
		make: { component: McpServerMake },
		settings: { component: McpServerSettings },
		status: { component: McpServerStatus },
	});
	thingPage(self, McpFilesKind, {
		title: messages.message("filesTitle"),
		icon: DataObjectIcon,
		views: [],
		configuration: true,
		make: { component: McpFilesMake },
		settings: { component: McpFilesSettings },
		hiddenLine: messages.message("filesHidden"),
	});
	self.contribute(Translations, messages.translations);
});
