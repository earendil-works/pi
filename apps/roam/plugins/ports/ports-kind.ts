// Port forwards on the server (`PortsKind`): each forwarding method reaches its machine's carrier as the caller where
// the thing is held. Manage's methods (people) are an owner's only. The forwards are their carriers'; the kind keeps
// only the agents' tools' switches, a value per thing of the plugin's (`switchesValue`): written by `making` from the
// input, read in the kind's order with `manage` last, flipped one switch at a time in the value's transaction (two
// flips at once both hold), and retired with its thing by the base.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import { ForwardCarriers } from "./contract.server.ts";
import { PORTS_SWITCHES, PortsKind, type PortsSwitch } from "./contract.ts";
import { carrierFor } from "./machine-carrier.ts";
import { ownerOf } from "./owner.ts";
import { portsPlugin } from "./plugin.ts";

/** The port forward tools' switches off, a value per thing (`switchesValue`). */
const PortsSwitches = portsPlugin.thingValue(PortsKind, "switches", switchesValue(PORTS_SWITCHES));

/** Serves `PortsKind` on `host`. */
export function servePortsKind(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, PortsKind, {
		values: [PortsSwitches],
		implement: ({ thing, workspace, caller, self }) => {
			const things = self.get(Things, {});
			const carriers = self.registry(ForwardCarriers);
			const rules = self.registry(MachineRules);
			const switches = PortsSwitches.at(self, thing);
			const on = (machine: MachineId, ctx: Ctx) =>
				carrierFor(rules, things, carriers.value, workspace, machine, caller, ctx);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(off)),
				switchTool: async ({ tool, on: switchedOn }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: PortsSwitch[] = [];
					await switches.update((off) => {
						written = inOrder(switchedOn ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},
				open: async ({ machine, port, ...change }, ctx) => {
					const person = await ownerOf(caller, ctx);
					return (await on(machine, ctx)).open(
						machine,
						{ port, ...change, opened: { kind: "person", person } },
						ctx,
					);
				},
				setPublic: async ({ machine, ...request }, ctx) => {
					await ownerOf(caller, ctx);
					return (await on(machine, ctx)).setPublic(machine, request, ctx);
				},
				close: async ({ machine, forward }, ctx) => {
					await ownerOf(caller, ctx);
					await (await on(machine, ctx)).close(machine, forward, ctx);
					return null;
				},
				forwardsOn: async ({ machine }, ctx) => (await on(machine, ctx)).read(machine, ctx),
				forwardPort: async ({ machine, conversation, port, ...change }, ctx) => {
					const opened = { kind: "agent", session: sessionOf(caller), conversation } as const;
					return (await on(machine, ctx)).open(machine, { port, ...change, opened }, ctx);
				},
				closePort: async ({ machine, port }, ctx) => {
					const carrier = await on(machine, ctx);
					const found = (await carrier.read(machine, ctx)).forwards.find((forward) => forward.port === port);
					if (found === undefined) return null;
					await carrier.close(machine, found.forward, ctx);
					return found;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await PortsSwitches.start(thing, inOrder(input.disabled ?? []), ctx);
		},
	});
}

/** Every switch the kind knows, in its order: the tools', then `manage`. */
const KNOWN: readonly PortsSwitch[] = [...PORTS_SWITCHES, MANAGE];

/** The switches of `names` the kind knows, in its order, each once (a name it no longer knows left out). */
function inOrder(names: readonly string[]): PortsSwitch[] {
	return KNOWN.filter((name) => names.includes(name));
}

/** The session whose agents `caller` is: Use is the agents' alone, so any other caller is refused. */
function sessionOf(caller: Caller): SessionId {
	if (caller.kind === "agent") return caller.session;
	throw forbidden("ports: only a session's agents forward ports with the tools");
}
