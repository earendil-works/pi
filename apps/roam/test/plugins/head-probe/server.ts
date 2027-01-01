// A plugin with scripts in the head of Pi's page: one that runs before any other plugin's and keeps what it reads of the
// address, and one that draws a way of its own to sign in on Pi's signed-out page.

import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";

const PASSKEY = `addEventListener("DOMContentLoaded", () => {
	const link = document.createElement("a");
	link.id = "passkey";
	link.textContent = "Sign in with a passkey";
	document.body.append(link);
});`;

const probe = plugin("roam-test-head-probe");

export default defineFacet((host) => {
	contribute(host, probe.id("address"), (self) =>
		self.contribute(PageHeadScripts, { source: "window.seenByPlugin = location.href;", when: "always" }),
	);
	contribute(host, probe.id("passkey"), (self) =>
		self.contribute(PageHeadScripts, { source: PASSKEY, when: "signedOut" }),
	);
});
