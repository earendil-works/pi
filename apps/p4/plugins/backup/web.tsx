// The backup plugin's web facet (target §5): the backup thing's page entry (its title and icon, no view of its own, its
// Settings part: `backup-settings.tsx`), the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { BackupSettings, BackupStatusLine } from "./backup-settings.tsx";
import { BackupKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: backupPlugin.name, title: messages.message("plugin"), Icon: CloudIcon });
	thingPage(self, BackupKind, {
		title: messages.message("kindTitle"),
		Icon: CloudIcon,
		views: [],
		Settings: BackupSettings,
		Status: BackupStatusLine,
	});
	self.contribute(Translations, messages.translations);
});
