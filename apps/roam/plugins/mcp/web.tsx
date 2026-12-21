// The mcp plugin's web facet: the MCP server's and MCP files' looks, make forms and Settings parts, the form of the
// agents' sign-in ask, and its texts.
// The MCP server has no view of its own.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DataObjectIcon, KeyIcon, PlugConnectIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { McpServerKind } from "./contract.ts";
import { McpFilesKind } from "./files-kind.ts";
import { McpFilesMake, McpFilesSettings } from "./files-settings.tsx";
import { messages } from "./messages.ts";
import { McpServerMake } from "./server-make.tsx";
import { McpServerSettings, McpServerStatus } from "./server-settings.tsx";
import { McpSignInDescription, McpSignInForm } from "./sign-in-form.tsx";
import { McpSignInRequest } from "./sign-in-request.ts";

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
	// The agents' ask for a person's sign-in at a server: its Sign in row in the conversation's card and the Inbox. Kept
	// mounted (hidden) through a reread, so a running sign-in isn't cancelled.
	requestForm(self, McpSignInRequest, McpSignInForm, {
		title: messages.message("signInAction"),
		icon: KeyIcon,
		description: McpSignInDescription,
		keepDraft: true,
	});
	self.contribute(Translations, messages.translations);
});
