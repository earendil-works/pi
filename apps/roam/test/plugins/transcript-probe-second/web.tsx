// A second plugin drawing what the transcript probe draws: a card for the probe's tool and a renderer for its entry
// kind, each the second for its name (the first by plugin name, the probe's, keeps it; this one is reported).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { entryRenderer, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ProbeNote } from "../transcript-probe/contract.ts";

export default defineFacet((_host, self) => {
	toolCard(self, "probe_tool", { result: () => <p data-second-result="">second</p>, hasResult: () => true });
	entryRenderer(self, ProbeNote, () => <p data-second-note="">second</p>);
});
