// The mcp plugin's web facet: the MCP server's and MCP files' looks, make forms and Settings parts, and its texts.
// The MCP server has no view of its own.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, DataObjectIcon, PlugConnectIcon, thingPage } from "@earendil-works/p4/v1/web";
import { McpServerKind } from "./contract.ts";
import { McpToolList } from "./contract.web.ts";
import { McpFilesKind } from "./files-kind.ts";
import { McpFilesMake, McpFilesSettings } from "./files-settings.tsx";
import { messages } from "./messages.ts";
import { McpServerMake } from "./server-make.tsx";
import { McpServerSettings, McpServerStatus, ToolList } from "./server-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, McpServerKind, {
		title: messages.message("kindTitle"),
		icon: PlugConnectIcon,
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
	self.contribute(Components, [componentOf(McpToolList, ToolList)]);
	self.contribute(Translations, messages.translations);
});
