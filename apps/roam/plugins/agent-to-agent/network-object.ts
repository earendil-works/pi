// The agent network in effect at a workspace on the server, for the note atop its Share (`network-note.tsx`) in one
// hold beside Share's others. `NetworkInEffect { workspace }`, for whoever is present there, follows the caller's own
// things list of the kind there (what they are let in on, nearest last) to the thing in effect and the place it lives
// at (`network-follower.ts`), and holds `AgentNetwork { thing, place }` for them: one per network for every caller,
// whether messaging, reading answers or stopping is on (the thing's switches) and the place named. That one is read as
// the server: a row in the caller's list is theirs to read (every tick of the kind gives Read), and its place is above
// the workspace they are present at, on their way there, so theirs to name.

import {
	type Admission,
	type Admit,
	allow,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	ThingsList,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MessagesId, MessagesKind } from "./contract.ts";
import { attachNetwork, type HoldNetwork } from "./network-follower.ts";
import { NetworkInEffect, NetworkShown } from "./own.ts";
import { agentToAgentPlugin } from "./plugin.ts";
import { Switches } from "./switches.ts";

/**
 * The agent network of thing `thing`, living at `place`, as Share's note shows it (`network`): `none` while messaging,
 * reading answers and stopping are all switched off, else the thing and its place named; live as a switch flips and
 * the place is renamed. Read as the server; one per network, whoever's note shows it.
 */
export const AgentNetwork = agentToAgentPlugin.local("network", {
	version: 1,
	params: { thing: MessagesId, place: WorkspaceId },
	members: { network: NetworkShown },
});

/** Serves `AgentNetwork` and `NetworkInEffect` on `host` (see the file's head). */
export function serveNetwork(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AgentNetwork, ({ thing, place }, self) => {
		const off = Switches.at(self, thing).value;
		// The server is present everywhere: the place's info names it.
		const info = self.get(Workspace, { workspace: place }).info;
		return {
			network: self.derive([off, info], ([disabled, { workspace, kind, name }]) =>
				ACTING.every((tool) => disabled.includes(tool))
					? NONE
					: { kind: "network" as const, thing, place: { workspace, kind, name } },
			),
		};
	});
	host.serve(
		NetworkInEffect,
		({ workspace }, _principal, _admitted, self) => {
			// Held as the caller (the object's references act as its principal): their list, their rows.
			const listed = self.get(ThingsList, { workspace, kind: MessagesKind.name, from: "" });
			const runtime = self.registry(ServerRuntime);
			// The server's host, read at the hold: a network is the server's to read (see the file's head).
			const hold: HoldNetwork = (params, context) => runtime.value.host.hold(AgentNetwork, params, context);
			return {
				network: self.follow<NetworkShown>((observer, context) =>
					attachNetwork(listed.list, workspace, hold, observer, context),
				),
			};
		},
		{ admit: admitPresent },
	);
}

/** The tools whose being on lets people act on the network's other sessions. */
const ACTING = ["send", "answer", "stop"] as const;

const NONE: NetworkShown = { kind: "none" };

const PRESENT = allow({});
const NOT_PRESENT: Admission<never> = deny("agent-to-agent: not present there");

/** `NetworkInEffect`'s admission: the caller present at the workspace (their answer there), live. */
const admitPresent: Admit<typeof NetworkInEffect, PiRoamPrincipal> = ({ workspace }, principal, self) =>
	self.derive([givesTo(self, workspace, callerOfPrincipal(principal))], ([answers]) =>
		// `workspace` is the caller's text (an inherited property of the answers object is no row).
		Object.hasOwn(answers, workspace) ? PRESENT : NOT_PRESENT,
	);
