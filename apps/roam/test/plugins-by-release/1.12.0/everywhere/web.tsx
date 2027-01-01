// Written for 1.12.0 and never changed: a hold of version 1 of the plugins for as long as the page is open.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { pageHold, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";

const READ = ["status"] as const;

export default defineFacet((_host, self) => {
	pageHold(self, function PluginsHold() {
		const me = useMe();
		const held = useHeld(ControlPlugins, me?.kind === "person" && me.owner ? {} : undefined, READ);
		if (held.kind === "ready")
			document.documentElement.dataset.everywhere = `${ControlPlugins.version} ${held.held.data.status.kind}`;
		return null;
	});
});
