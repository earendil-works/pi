// A document whose fields use both the base and another plugin's schema, as published in 1.11.0.
import { defineFacet, obj, PluginManifest } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { catalog, Catalog } from "./contract.ts";

const Saved = catalog.document("saved", {
	version: 1,
	schema: obj({ manifest: PluginManifest, choice: ModelChoice }),
	initial: () => ({
		manifest: { name: catalog.name, version: "1.0.0", title: "Catalog", description: "", icon: null, requires: [], default: "on" },
		choice: { provider: "", model: "", thinking: "off" },
	}),
	persist: true,
	checkpointWhen: () => false,
});

export default defineFacet((host) => {
	host.serve(Catalog, (_params, self) => {
		const saved = self.document(Saved);
		return { read: async () => saved.value.manifest.title + " " + saved.value.choice.model };
	});
});
