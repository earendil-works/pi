// A test plugin allowing a host name beside the public address's own: `other.example`
// (`plugins/public-address/test/server.test.ts`), or the one a test's environment gives, its port with it
// (`plugins/things/test/invite-host.test.ts`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, "roam-test-other-host.hosts", (self) => {
		self.contribute(Http, { hosts: [process.env.PI_ROAM_TEST_OTHER_HOST ?? "other.example"] });
	});
});
