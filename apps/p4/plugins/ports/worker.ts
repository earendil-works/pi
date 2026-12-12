// The ports plugin on a session's worker: the port forwards kind's harness part. While the nearest port forwards thing
// the session holds (`override`: the last held) grants the agents Use, they get the forward tools (`agent-tools.ts`),
// acting on the machine the calling conversation works on, read from the open harness (`SessionHarness`) at the call;
// without Use (taken away, or none held, as in a quiet place) no tool.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { SessionHarness, thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { type LocationOf, portTools } from "./agent-tools.ts";
import { PortsKind } from "./contract.ts";
import { portsPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	// The part reads the open harness: a registry is read from an object's `self` (a facet's setup only contributes), so
	// the part comes from a host-lifetime object of its own.
	contribute(host, portsPlugin.id("agent-part"), (self) => {
		const harness = self.registry(SessionHarness);
		const locationOf: LocationOf = async (conversation, context) => harness.value?.location(conversation, context);
		thingHarness(self, PortsKind, (things) => {
			const nearest = things.at(-1);
			// The grant as published decides what is offered; the call checks the reference again.
			if (nearest === undefined || !nearest.granted.has("use")) return {};
			return {
				description: "Port forwards: give a dev server on the machine you work on an address of its own.",
				tools: portTools(nearest, locationOf),
			};
		});
	});
});
