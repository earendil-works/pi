// The things components' page tests in a real page: what the things probe (`test/plugins/things-probe`) draws.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";

/** The page's root, as the page draws it: the probe's page, showing the component the address names (`?probe=`). */
export function ProbeRoot() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}
