// The control plugin's web facet: the cards of the agents' apply, restart, config, errors, list, switch, plugin source
// and new plugin tools (`cards.tsx`), and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, ShapesIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	APPLY_CARD,
	CHECK_UPDATES_CARD,
	CONFIG_CARD,
	ERRORS_CARD,
	INSTALL_CARD,
	LIST_CARD,
	NEW_CARD,
	REMOVE_CARD,
	RESTART_CARD,
	RETRY_CARD,
	SOURCES_CARD,
	SWITCH_CARD,
	UPDATE_CARD,
} from "./cards.tsx";
import { PLUGIN_SWITCHES, PluginToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	APPLY_TOOL,
	CHECK_UPDATES_TOOL,
	CONFIG_TOOL,
	ERRORS_TOOL,
	INSTALL_TOOL,
	LIST_TOOL,
	NEW_TOOL,
	REMOVE_TOOL,
	RESTART_TOOL,
	RETRY_TOOL,
	SOURCES_TOOL,
	SWITCH_TOOL,
	UPDATE_TOOL,
} from "./tool-names.ts";

export default defineFacet((_host, self) => {
	toolCard(self, APPLY_TOOL, APPLY_CARD);
	toolCard(self, RESTART_TOOL, RESTART_CARD);
	toolCard(self, CONFIG_TOOL, CONFIG_CARD);
	toolCard(self, ERRORS_TOOL, ERRORS_CARD);
	toolCard(self, LIST_TOOL, LIST_CARD);
	toolCard(self, SWITCH_TOOL, SWITCH_CARD);
	toolCard(self, SOURCES_TOOL, SOURCES_CARD);
	toolCard(self, CHECK_UPDATES_TOOL, CHECK_UPDATES_CARD);
	toolCard(self, INSTALL_TOOL, INSTALL_CARD);
	toolCard(self, REMOVE_TOOL, REMOVE_CARD);
	toolCard(self, UPDATE_TOOL, UPDATE_CARD);
	toolCard(self, RETRY_TOOL, RETRY_CARD);
	toolCard(self, NEW_TOOL, NEW_CARD);
	self.contribute(Translations, messages.translations);
	switchesPage(self, PluginToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: ShapesIcon,
		switches: PLUGIN_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			apply: {
				heading: messages.message("groupRuntime"),
				label: messages.message("toolApply"),
				line: messages.message("toolApplyLine"),
			},
			restart: { label: messages.message("toolRestart"), line: messages.message("toolRestartLine") },
			config: { label: messages.message("toolConfig") },
			errors: { label: messages.message("toolErrors"), line: messages.message("toolErrorsLine") },
			list: { heading: messages.message("groupPlugins"), label: messages.message("toolList") },
			switch: { label: messages.message("toolSwitch") },
			sources: { heading: messages.message("groupSources"), label: messages.message("toolSources") },
			check_updates: { label: messages.message("toolCheckUpdates") },
			install: { label: messages.message("toolInstall"), line: messages.message("toolInstallLine") },
			remove: { label: messages.message("toolRemove"), line: messages.message("toolRemoveLine") },
			update: { label: messages.message("toolUpdate") },
			retry: { label: messages.message("toolRetry") },
			new: { label: messages.message("toolNew"), line: messages.message("toolNewLine") },
		},
	});
});
