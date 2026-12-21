// The secrets plugin's page facet: its Vault settings, the recovery-key row used by Backup Settings, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, KeyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { RecoveryKeyRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { RecoveryKeyRowPart } from "./recovery-key-row.tsx";
import { VaultSettingsKind } from "./vault-settings.ts";
import { VaultSettingsPart } from "./vault-settings-view.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, VaultSettingsKind, {
		title: messages.message("vault"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		settings: { component: VaultSettingsPart },
	});
	self.contribute(Components, [componentOf(RecoveryKeyRow, RecoveryKeyRowPart)]);
});
