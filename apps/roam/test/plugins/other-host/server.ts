// A test plugin allowing the host name `other.example` beside the public address's own (`plugins/public-address/test/server.test.ts`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, "roam-test-other-host.hosts", (self) => {
		self.contribute(Http, { hosts: ["other.example"] });
	});
});
