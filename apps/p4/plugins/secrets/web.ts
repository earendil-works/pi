// The secrets plugin's page facet: its texts (person-facing errors among them), and the owner's recovery key: its row
// in Settings' This Pi (`PiSettings`) and the components it offers (`RecoveryKeyRow`, `RestoreKey`: Home's ask on a
// restored Pi).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, PiSettings } from "@earendil-works/p4/v1/web";
import { RecoveryKeyRow, RestoreKey } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { RecoveryKeyRowPart } from "./recovery-key-row.tsx";
import { RestoreKeyCard } from "./restore-key-card.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "recovery-key", order: 20, component: RecoveryKeyRowPart });
	self.contribute(Components, [
		componentOf(RecoveryKeyRow, RecoveryKeyRowPart),
		componentOf(RestoreKey, RestoreKeyCard),
	]);
});
