// The clock's own page, its manifest and its icon, at addresses of the plugin's own. All three are public: a browser
// fetches a manifest and an app's icon without the page's sign-in, and the page shows nothing of this Pi.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { clockPage } from "./clock-page.ts";
import { ICON } from "./icon.ts";
import { CLOCK_PATH, clockPlugin } from "./plugin.ts";

/** The app as a browser installs it: its identity, its start and its scope are all the plugin's own path. */
const MANIFEST = JSON.stringify({
	id: CLOCK_PATH,
	start_url: CLOCK_PATH,
	scope: CLOCK_PATH,
	name: "Clock",
	display: "standalone",
	background_color: "#1b1b1b",
	theme_color: "#1b1b1b",
	icons: ["any", "maskable"].map((purpose) => ({
		src: `${CLOCK_PATH}icon.png`,
		sizes: "512x512",
		type: "image/png",
		purpose,
	})),
});

export default defineFacet((host) => {
	contribute(host, clockPlugin.id("page"), (self) => {
		self.contribute(Http, {
			routes: {
				[`GET ${CLOCK_PATH}`]: {
					public: true,
					page: true,
					handler: async ({ nonce }) => ({ kind: "html", body: clockPage(nonce) }),
				},
				[`GET ${CLOCK_PATH}manifest.webmanifest`]: {
					public: true,
					handler: async () => ({
						kind: "html",
						body: MANIFEST,
						headers: { "Content-Type": "application/manifest+json" },
					}),
				},
				[`GET ${CLOCK_PATH}icon.png`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "image/png",
						inline: true,
						size: ICON.length,
						read: async (offset, length) => ICON.subarray(offset, offset + length),
					}),
				},
			},
		});
	});
});
