// The kept probe on the page: the gauge's Settings part draws the `kept` it gets (`data-kept-probe-part`: the layer,
// `""` for a thing nobody keeps), so a case sees the part get it and follow a change of its layer in place.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon, type ThingSettingsProps, thingPage } from "@earendil-works/pi-roam/v1/web";
import { GaugeKind, label } from "./contract.ts";
import { keptProbePlugin } from "./plugin.ts";

/** The probe's texts. */
const messages = keptProbePlugin.messages({ en: { use: "Use", gauge: "Gauge" } });

/** The gauge's Settings part: who keeps it, by layer. */
function GaugeSettings({ kept }: ThingSettingsProps<typeof GaugeKind>) {
	return <p data-kept-probe-part={kept?.layer ?? ""} />;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, GaugeKind, {
		title: label("gauge"),
		icon: DescriptionIcon,
		views: [],
		configuration: true,
		settings: { component: GaugeSettings },
	});
});
