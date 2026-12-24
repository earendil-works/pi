// The invite sheet's made link (`LinkToCopy`, `invite-dialog.tsx`) on a page at a host name instead of a loopback address:
// the relative link completed with that page's origin, with no note that it works only on this device, nor a
// plugin's part at `invite` (`PublicAddressParts`): both show on the same Pi's loopback address, looked at first. A full page, as a
// component test's page is always at 127.0.0.1. The Pi answers a page at a host name through HTTPS alone, which something
// before it ends (a proxy, a tunnel): here a TLS server in this process that passes each connection on. The name is
// `pi.localhost`, which the browser takes to this machine itself. The note on a loopback address: `invite-sheet.test.ts`.

import assert from "node:assert/strict";
import { type AddressInfo, connect } from "node:net";
import { describe, it } from "node:test";
import { createServer } from "node:tls";
import { fileURLToPath } from "node:url";
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { holder, makeLink, openInvite } from "./share-page.ts";

/** A plugin that lets the server answer at the host name in `PI_ROAM_TEST_OTHER_HOST`. */
const OTHER_HOST = fileURLToPath(new URL("../../../test/plugins/other-host", import.meta.url));

/** A plugin with a part at `invite`. */
const ADDRESS_PART = fileURLToPath(new URL("../../../test/plugins/address-part", import.meta.url));

/** A certificate `pi.localhost` signed itself, and its key: this file's alone, trusted by nobody. */
const CERTIFICATE = {
	key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgpTkGNV8ze+eWaRyu
uW9q20srLG4J28/YGXOqVefHY9ehRANCAAQs7+HqY8F7WY+UVpfAu0MGKt1OUHyN
kDW0AwqGHICrerVttxoL/uGjLgPhf82ef56F8KoYvSfPrROLXijbSSf7
-----END PRIVATE KEY-----`,
	cert: `-----BEGIN CERTIFICATE-----
MIIBnjCCAUSgAwIBAgIUbgMTQB7YF/2/4uSV56b/tB8oo3QwCgYIKoZIzj0EAwIw
FzEVMBMGA1UEAwwMcGkubG9jYWxob3N0MCAXDTI2MTIyMzE0Mzg0N1oYDzIxMjYx
MTI5MTQzODQ3WjAXMRUwEwYDVQQDDAxwaS5sb2NhbGhvc3QwWTATBgcqhkjOPQIB
BggqhkjOPQMBBwNCAAQs7+HqY8F7WY+UVpfAu0MGKt1OUHyNkDW0AwqGHICrerVt
txoL/uGjLgPhf82ef56F8KoYvSfPrROLXijbSSf7o2wwajAdBgNVHQ4EFgQUsMuS
cZIyigSkmh+lk5yoOvVfcLcwHwYDVR0jBBgwFoAUsMuScZIyigSkmh+lk5yoOvVf
cLcwDwYDVR0TAQH/BAUwAwEB/zAXBgNVHREEEDAOggxwaS5sb2NhbGhvc3QwCgYI
KoZIzj0EAwIDSAAwRQIhAJkyXNsx0lPsO5bhfJLyh1OOR9uxL2bUdytnDuPwuez5
AiBcWuaYs/QzZMxXzc6XIIeqnSiKojJQm2ZcJlkljOmYFg==
-----END CERTIFICATE-----`,
};

/** Ends TLS on a port of its own and passes what comes over it to `port()`, both ways. */
async function httpsBefore(port: () => number): Promise<{ readonly host: string; close(): void }> {
	const open = new Set<{ destroy(): void }>();
	const front = createServer(CERTIFICATE, (outer) => {
		const inner = connect(port(), "127.0.0.1");
		for (const [socket, other] of [
			[outer, inner],
			[inner, outer],
		] as const) {
			open.add(socket);
			socket.on("error", () => {});
			socket.once("close", () => {
				open.delete(socket);
				other.destroy();
			});
		}
		outer.pipe(inner).pipe(outer);
	});
	await new Promise<void>((listening) => front.listen(0, "127.0.0.1", listening));
	return {
		host: `pi.localhost:${(front.address() as AddressInfo).port}`,
		close: () => {
			front.close();
			for (const socket of open) socket.destroy();
		},
	};
}

describe("the invite sheet on a page at a host name", { skip: BROWSER_SKIP }, () => {
	it("completes a relative link with the page's origin, with no note that it works only on this device", async (t) => {
		let port = 0;
		const https = await httpsBefore(() => port);
		t.after(() => https.close());
		process.env.PI_ROAM_TEST_OTHER_HOST = https.host;
		t.after(() => delete process.env.PI_ROAM_TEST_OTHER_HOST);
		const w = await pageWorld({ plugins: [THINGS_PROBE, OTHER_HOST, ADDRESS_PART], as: "admin", viewport: DESKTOP });
		try {
			const { browser, server } = w.page;
			port = server.port;
			// On the loopback address the note and the offer are there.
			await w.probe("share");
			await holder(w);
			await openInvite(w);
			await makeLink(w);
			await w.shows("[data-things-invite-local]");
			await w.shows("[data-test-offer]");
			const origin = `https://${https.host}`;
			await browser.call("Security.setIgnoreCertificateErrors", { ignore: true });
			// Storage is the origin's: the sign-in goes along to the name's.
			const stored = JSON.stringify(SIGN_IN_STORAGE);
			const token = await browser.evaluate<string>(`localStorage.getItem(${stored})`);
			await browser.open(`${origin}/_pi-roam/signed-in`);
			await browser.evaluate(`localStorage.setItem(${stored}, ${JSON.stringify(token)})`);
			await browser.open(`${origin}/w/${w.team}?probe=share&w=${w.team}`);
			await holder(w);
			await openInvite(w);
			const secret = await makeLink(w);
			const url = await browser.evaluate<string>(`document.querySelector("[data-things-invite-url]").value`);
			assert.equal(url, `${origin}/_pi-roam/invite/#${secret}`);
			assert.ok(await w.gone("[data-things-invite-local]"), "no note");
			assert.ok(await w.gone("[data-test-offer]"), "no offer");
			const redeemed = await w.store((store, ctx) => store.redeemInvite({ link: secret, name: "Kim" }, ctx));
			assert.equal(redeemed.kind, "made", "the link the server made");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
