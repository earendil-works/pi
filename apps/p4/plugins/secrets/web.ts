// The secrets plugin's page facet: its texts (person-facing errors among them), and the owner's recovery key: its row
// in Settings' This Pi (`PiSettings`) and the component it offers (`RecoveryKeyRow`).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, PiSettings } from "@earendil-works/p4/v1/web";
import { RecoveryKeyRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { RecoveryKeyRowPart } from "./recovery-key-row.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "recovery-key", order: 20, component: RecoveryKeyRowPart });
	self.contribute(Components, [componentOf(RecoveryKeyRow, RecoveryKeyRowPart)]);
});
