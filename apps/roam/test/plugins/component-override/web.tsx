// A plugin replacing the base probe's `placed` component (test code): it sorts after the probe in plugin order, so only
// its declared override (`replaces`) makes it win, with nothing reported.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, plugin } from "@earendil-works/pi-roam/v1/web";

/**
 * The base probe's token, declared again under the probe's plugin name: a token is its name, and a test plugin has no
 * import of another's web facet, so this names the same token as the probe's own declaration.
 */
const Placed = plugin("roam-test-base-probe").component<{ readonly label: string }>("placed");

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(Placed, ({ label }) => <p data-placed="replaced">{label} replaced</p>, { replaces: true }),
	]);
});
