// The relay stand-in on the server: shows this p4 inside the Radius shell without p4's Radius plugin. It reads
// `<data directory>/relay-stand-in.json` (none: it does nothing), keeps the host link to Radius's relay (`link.ts`),
// admits the loopback requests it marks as relayed (`admission.ts`), and signs the owner in through them (`sign-in.ts`:
// a fresh owner link, so a relayed sign-in drops an owner link `p4 owner-link` made before). A dev-only stand-in for
// p4's Radius plugin (ERNDL-721: no flow control, the owner only, no forwards, guests or shares), used by ERNDL-1199's
// local end-to-end run and its test: a test fixture of the host bridge, no built-in plugin. It lives in the host
// bridge's `test/` folder, which no build reads and no release ships; only the run that copies it into a Pi's user root
// loads it.

import { contribute, defineFacet, plugin } from "@earendil-works/p4/v1";
import { Http, ServerRuntime } from "@earendil-works/p4/v1/server";
import { RelayMark } from "./admission.ts";
import { readConfig } from "./config.ts";
import { keepLink } from "./link.ts";
import { serveSignIn } from "./sign-in.ts";

export default defineFacet((host) => {
	contribute(host, plugin("@earendil-works/p4-relay-stand-in").id("relay"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const mark = new RelayMark();
		self.contribute(Http, { relays: [mark.relay] });
		serveSignIn(self);
		self.onLive(async (ctx) => {
			const read = await readConfig(runtime.value.dataDir);
			switch (read.kind) {
				case "none":
					console.info(`relay-stand-in: no ${read.path}, not connecting to Radius`);
					return;
				case "invalid":
					throw new Error(`relay-stand-in: ${read.path} is no configuration: ${read.reason}`);
				case "config":
					return keepLink(read.config, { mark, port: () => runtime.value.listening()?.port }, ctx);
			}
		});
	});
});
