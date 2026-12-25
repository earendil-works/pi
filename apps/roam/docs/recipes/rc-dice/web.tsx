// The dice plugin on the page: the dice tools' switches in Settings and in their make form.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BuildIcon, CheckRow } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { DICE_SWITCHES, DiceToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	switchesPage(self, DiceToolsKind, {
		title: messages.message("toolsTitle"),
		icon: BuildIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: DICE_SWITCHES,
		labels: {
			roll: { label: messages.message("toolRoll") },
			pick: { label: messages.message("toolPick") },
		},
	});
	self.contribute(Translations, messages.translations);
});
