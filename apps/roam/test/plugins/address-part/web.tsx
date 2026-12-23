// A plugin's part under an invite link that works only on this device (`PublicAddressParts` at `invite`), as the Radius
// and public address plugins contribute theirs, drawn at once: it reads nothing, so where it isn't shown right after the
// link, it never comes (`plugins/things/test/invite-host.test.ts`).

import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";

/** The maker of the plugin's names. */
const addressPartPlugin = plugin("roam-test-address-part");

export default defineFacet((_host, self) => {
	self.contribute(PublicAddressParts, [
		{
			slot: "invite",
			part: addressPartPlugin.id("offer"),
			order: 10,
			component: () => <p data-test-offer="">Offer</p>,
		},
	]);
});
