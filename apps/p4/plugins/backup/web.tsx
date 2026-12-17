// The backup plugin's web facet (target §5): the backup thing's page entry, the restore card and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, Components, componentOf, thingPage } from "@earendil-works/p4/v1/web";
import { BackupSettings, BackupStatusLine, SETTINGS_READ, STATUS_READ } from "./backup-settings.tsx";
import { BackupKind } from "./contract.ts";
import { RestoreBackup, RestoreOffered } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { RestoreCard } from "./restore-card.tsx";
import { RestoreOfferedView } from "./restore-offered.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, BackupKind, {
		title: messages.message("kindTitle"),
		icon: CloudIcon,
		views: [],
		configuration: true,
		settings: { component: BackupSettings, read: SETTINGS_READ },
		status: { component: BackupStatusLine, read: STATUS_READ },
	});
	self.contribute(Components, [
		componentOf(RestoreBackup, RestoreCard),
		componentOf(RestoreOffered, RestoreOfferedView),
	]);
	self.contribute(Translations, messages.translations);
});
