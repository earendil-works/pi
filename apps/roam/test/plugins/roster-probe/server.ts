// The roster probe on the server (test code, `plugins/things/test/group-view.component.test.tsx`): a source of groups
// synced from elsewhere, as the Radius plugin's organization is one, connected and verified from its start.

import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { type PluginGroupSource, PluginGroupSources } from "@earendil-works/pi-roam/v1/server";

/** The maker of the plugin's names. */
const rosterProbePlugin = plugin("roam-test-roster-probe");

/** The probe's one roster. */
const VERIFIED: PluginGroupSource = {
	kind: "verified",
	source: { plugin: rosterProbePlugin.name, provider: "test", scope: "example" },
};

export default defineFacet((host) => {
	contribute(host, rosterProbePlugin.id("roster"), (self) => self.contribute(PluginGroupSources, VERIFIED));
});
