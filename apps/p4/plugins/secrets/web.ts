// The secrets plugin's page facet: its texts, the Secrets entry and the recovery-key row used by Backup Settings.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, PiSettings } from "@earendil-works/p4/v1/web";
import { RecoveryKeyRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { RecoveryKeyRowPart } from "./recovery-key-row.tsx";
import { SecretsSettingsRow } from "./secrets-settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "secrets", order: 20, component: SecretsSettingsRow });
	self.contribute(Components, [componentOf(RecoveryKeyRow, RecoveryKeyRowPart)]);
});
