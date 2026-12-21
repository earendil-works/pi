// The redirect probe's flow name and methods (test code), which its facets and the tests share.

import type { AuthRedirectAccepts } from "@earendil-works/pi-roam/v1";
import type { FlowName } from "@earendil-works/pi-roam/v1/auth";

/** The probe's flow: made here (test code), not a kind's. */
export const PROBE_FLOW = "roam-test-redirect-probe.flow" as FlowName;

/** An https host the probe admits; its requests still reach the test server's loopback listener. */
export const PROBE_HOST = "pi.example.test";

/** What each method asks the catcher to accept. */
export const ACCEPTS: Readonly<Record<string, AuthRedirectAccepts>> = {
	loopback: { type: "loopback" },
	any: { type: "any" },
	exact: { type: "exact", uri: "http://localhost:1455/auth/callback" },
};

/**
 * The probe's login flow (`server.ts`), shaped as pi-ai's browser logins: `oauth`, a browser method whose choice names
 * its browser login the default (an address, then a pasted code) beside a device code; `plain`, a choice without a
 * default; `key`, an API key's question; `device`, a browser method showing a device code first.
 */
export const LOGIN_FLOW = "roam-test-redirect-probe.login" as FlowName;

/** The device code the login flow's code path shows. */
export const PROBE_CODE = "PROB-E123";
