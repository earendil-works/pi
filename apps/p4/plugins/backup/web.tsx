// The backup plugin's web facet (target §5): the backup thing's page entry (its title and icon, no view of its own, its
// Settings part: `backup-settings.tsx`), the plugin's heading in the add dialog, the owner's restore card it offers
// (`RestoreBackup`: `restore-card.tsx`), and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, Components, componentOf, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { BackupSettings, BackupStatusLine, SETTINGS_READ, STATUS_READ } from "./backup-settings.tsx";
import { BackupKind } from "./contract.ts";
import { RestoreBackup } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";
import { RestoreCard } from "./restore-card.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: backupPlugin.name, title: messages.message("plugin"), icon: CloudIcon });
	thingPage(self, BackupKind, {
		title: messages.message("kindTitle"),
		icon: CloudIcon,
		views: [],
		configuration: true,
		settings: { component: BackupSettings, read: SETTINGS_READ },
		status: { component: BackupStatusLine, read: STATUS_READ },
	});
	self.contribute(Components, [componentOf(RestoreBackup, RestoreCard)]);
	self.contribute(Translations, messages.translations);
});
