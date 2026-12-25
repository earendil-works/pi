// The ports plugin on a session's worker: the port forwards kind's harness part and its own tools.
// The agents get the forward tools while the nearest port forwards thing the session holds (`override`: the last held)
// grants them Use, each only while its switch is on; without it (taken away, or none held, as in a quiet place) no
// tool, the kind's own neither. The part is given again when the switches change, so the next request lacks a tool switched off (a call of it
// the model emitted before is refused, `agent-tools.ts`). The kind's own tools (`make`, `config`, `switch`) are the
// agents' while `manage` is on (`switchesTools`, withheld by `managedPart`).

import { contribute, defineFacet, type ThingId, withTicks } from "@earendil-works/pi-roam/v1";
import { MANAGE, switchOf } from "@earendil-works/pi-roam/v1/harness";
import {
	againWhen,
	managedPart,
	SessionHarness,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type LocationOf, PORTS_DESCRIPTION, portTools } from "./agent-tools.ts";
import { PORTS_SWITCHES, PortsKind } from "./contract.ts";
import { portsPlugin } from "./plugin.ts";

/** Every switch, in the kind's order: the tools', then `manage`. */
const SWITCHES = [...PORTS_SWITCHES, MANAGE] as const;

export default defineFacet((host, self) => {
	// The part reads the open harness: a registry is read from an object's `self` (a facet's setup only contributes), so
	// the part comes from a host-lifetime object of its own.
	contribute(host, portsPlugin.id("agent-part"), (part) => {
		const harness = part.registry(SessionHarness);
		const locationOf: LocationOf = async (conversation, context) => harness.value?.location(conversation, context);
		// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the
		// part again, and a tool built from the one before refuses its call from then on.
		let nearestNow: ThingId | undefined;
		const session = { locationOf, inEffect: (thing: ThingId) => thing === nearestNow };
		thingHarness(part, PortsKind, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			// The grant as published decides what is offered; the call checks the reference again.
			const read = nearest?.granted.has("use") === true ? withTicks(nearest.ref, "read") : undefined;
			if (nearest === undefined || read === undefined) return managedPart(undefined);
			const off: readonly string[] = read.disabled.value;
			const tools = portTools(nearest, session).filter((tool) => !off.includes(switchOf(tool.name)));
			return {
				tools,
				...(tools.length === 0 ? { description: "Port forward tools: settings only." } : {}),
				...managedPart(off),
				// The switches off as one string in the kind's order, compared with `===`: an exception to the repo's
				// no-serialized-compare rule (a rare flip; simple), as the harness's tool switches do.
				again: againWhen([read.disabled], (now) => SWITCHES.filter((name) => now.includes(name)).join(",")),
			};
		});
	});
	switchesTools(self, PortsKind, {
		description: PORTS_DESCRIPTION,
		// `manage` too: an agent may switch the kind's own tools off, and `config` reads it.
		names: PORTS_SWITCHES,
		seed: "Port forward tools",
		makes: "a port forward",
	});
});
