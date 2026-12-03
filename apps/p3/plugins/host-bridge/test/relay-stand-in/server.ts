// The relay stand-in on the server: shows this p3 inside the Radius shell without p3's Radius plugin. It reads
// `<data directory>/relay-stand-in.json` (none: it does nothing), keeps the host link to Radius's relay (`link.ts`),
// admits the loopback requests it marks as relayed (`admission.ts`), signs them in as the machine's owner and tracks
// their `/chord` links (`links.ts`).
// A dev-only stand-in for p3's Radius plugin (ERNDL-721: no flow control, the owner only, no forwards, guests or
// shares), used by ERNDL-1199's local end-to-end run and its test: a test fixture of the host bridge, no built-in plugin.

import { contribute, defineFacet } from "@earendil-works/p3/v1";
import { Authenticators, Http, LinkOpened, ServerRuntime, ThingsStore } from "@earendil-works/p3/v1/server";
import { RELAY, RelayMark } from "./admission.ts";
import { readConfig } from "./config.ts";
import { keepLink } from "./link.ts";
import { RelayedLinks } from "./links.ts";

export default defineFacet((host) => {
	contribute(host, "relay-stand-in", (self) => {
		const runtime = self.registry(ServerRuntime);
		const things = self.get(ThingsStore, {});
		const mark = new RelayMark();
		const links = new RelayedLinks();
		self.contribute(Http, { relays: [mark.relay] });
		self.contribute(LinkOpened, links.hook);
		// Only the stand-in's marked requests: Radius vouched that the server's owner opened their channel.
		self.contribute(Authenticators, async (request, context) => {
			if (request.provenance.kind !== "relayed" || request.provenance.relay !== RELAY) return undefined;
			const owner = await things.machineOwner({}, context);
			return { kind: "person", id: owner.person, name: owner.name };
		});
		self.onLive(async (ctx) => {
			const read = await readConfig(runtime.value.dataDir);
			switch (read.kind) {
				case "none":
					console.info(`relay-stand-in: no ${read.path}, not connecting to Radius`);
					return;
				case "invalid":
					throw new Error(`relay-stand-in: ${read.path} is no configuration: ${read.reason}`);
				case "config":
					try {
						return await keepLink(read.config, { mark, links, port: () => runtime.value.listening()?.port }, ctx);
					} finally {
						// The stand-in closes: the next object (a reload's) tracks none of these links.
						links.closeAll();
					}
			}
		});
	});
});
