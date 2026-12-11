// A stand-in for the radius plugin's access, for a test against a real Radius with a bearer it was given (the plugin's
// device-code sign-in takes none): contributes `RadiusAccess` from the variable `P4_TEST_RADIUS_ACCESS` (`{ gateway,
// organization, token }` as JSON, set by the test before the server starts, in its own process); without it, this Pi
// counts as not signed in to Radius. A test loading it leaves the radius plugin out (`leaveOut: ["radius"]`), so it
// serves the registry in the plugin's place.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { RadiusAccess } from "@earendil-works/p4/v1/server/radius";
import { radiusAccessPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	host.serve(RadiusAccess, { compose: ([first]) => first?.value });
	contribute(host, radiusAccessPlugin.id("access"), (self) => {
		const text = process.env.P4_TEST_RADIUS_ACCESS;
		if (text === undefined) return;
		// The test set it.
		const { gateway, organization, token } = JSON.parse(text) as Record<string, string>;
		self.contribute(RadiusAccess, { gateway: gateway!, organization: organization!, token: async () => token! });
	});
});
