// The mcp plugin's web facet: the MCP server's look (its title and icon, in a place's Settings, the add sheet and its
// Settings face; no view of its own), its Make form (`server-make.tsx`), its status line and Settings part
// (`server-settings.tsx`), and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { LanIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { McpServerKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpServerMake } from "./server-make.tsx";
import { McpServerSettings, McpServerStatus } from "./server-settings.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: mcpPlugin.name, title: messages.message("plugin"), Icon: LanIcon });
	thingPage(self, McpServerKind, {
		title: messages.message("kindTitle"),
		Icon: LanIcon,
		views: [],
		Make: McpServerMake,
		Settings: McpServerSettings,
		Status: McpServerStatus,
	});
	self.contribute(Translations, messages.translations);
});
