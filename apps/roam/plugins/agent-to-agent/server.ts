// The agent to agent plugin on the server: its kind registered with the things layer (`thingServer`, target §4) over
// its switches, a value per thing (written by `making` from its input, one switch flipped in the value's transaction,
// retired with the thing by the base), and its broker methods (`broker.ts`), which act as the server; its store
// (`store.ts`), emptied of a session removed for good (`SessionRemoved`), a session's inbox (`inbox-object.ts`, for its
// Settings and the agents' `inbox` tool), the agent network in effect at a workspace for the note on Share
// (`network-object.ts`), and its Selection of a network's sessions (`list.ts`). The plugin makes no thing itself but
// through its `seed`.

import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { type Broker, brokerMethods } from "./broker.ts";
import { SessionInboxes } from "./contract.server.ts";
import { A2A_SWITCHES, MessagesKind } from "./contract.ts";
import { sessionNow } from "./facts.ts";
import { inboxSet } from "./inbox.ts";
import { serveSessionInbox } from "./inbox-object.ts";
import { NetworkSessions } from "./list.ts";
import { serveNetwork } from "./network-object.ts";
import { A2AStore } from "./own.server.ts";
import { serveStore } from "./store.ts";
import { Switches } from "./switches.ts";

/** The switches the kind knows among `names`, in its order (`manage` last), each once. */
const KNOWN = [...A2A_SWITCHES, MANAGE] as const;
const inKindOrder = (names: readonly string[]) => KNOWN.filter((name) => names.includes(name));

export default defineFacet((host, self) => {
	serveStore(host);
	serveSessionInbox(host);
	host.serve(SessionInboxes, () => ({
		set: async ({ session, inbox }, ctx) => {
			const live = await sessionNow(session, ctx);
			if (live === undefined) throw invalid("args", `agent-to-agent: no live session ${session}`);
			return inboxSet(session, inbox, live.private, ctx);
		},
	}));
	serveNetwork(host);
	// A session removed for good takes its inbox and every grant it gave or holds.
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(A2AStore, {})).forget({ session }, ctx);
	});
	serveSelections(host, [NetworkSessions]);
	thingServer(host, MessagesKind, {
		values: [Switches],
		implement: ({ thing, caller, self }) => {
			const switches = Switches.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			const broker = {
				thing,
				caller,
				disabled: () => switches.value.value,
				// The server's host, read at the call: the broker acts as the server.
				host: { root: (fn, ctx) => runtime.value.host.root(fn, ctx) },
			} satisfies Broker;
			return {
				disabled: () => self.derive([switches.value], ([off]) => inKindOrder(off)),
				switchTool: async ({ tool, on }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: (typeof KNOWN)[number][] = [];
					await switches.update((off) => {
						written = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},
				...brokerMethods(broker),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Switches.start(thing, inKindOrder(input.disabled), ctx);
		},
	});
});
