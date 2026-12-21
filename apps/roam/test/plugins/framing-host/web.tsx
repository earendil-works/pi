// A framing host's link base for the link sites' page tests (test code): it contributes `LINK_BASE` to `LinkBase`, as
// the host bridge does once a framing host gave one, and another base whenever the page dispatches `BASE_EVENT`.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { LinkBase } from "@earendil-works/pi-roam/v1/web";
import { BASE_EVENT, LINK_BASE } from "./link-base.ts";
import { framingHostPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, framingHostPlugin.id("link-base"), (self) => {
		const base = self.writable<string | null>(LINK_BASE);
		self.contribute(LinkBase, base);
		self.open(
			async () => {
				// The test dispatches it as a `CustomEvent` whose `detail` is a base or `null`.
				const changed = (event: Event) => base.set((event as CustomEvent<string | null>).detail);
				addEventListener(BASE_EVENT, changed);
				return changed;
			},
			(changed) => removeEventListener(BASE_EVENT, changed),
		);
	});
});
