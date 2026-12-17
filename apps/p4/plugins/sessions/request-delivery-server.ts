// The Things delivery job reaches a session's worker as the server, after the Things transaction has committed.

import { contribute, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { ServerRuntime, SessionDeliveries, Things } from "@earendil-works/p4/v1/server";
import { RequestDeliveries } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

export function serveRequestDeliveryBridge(host: FacetHost<P4Principal>): void {
	contribute(host, sessionsPlugin.id("request-delivery-bridge"), (self) => {
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		self.contribute(SessionDeliveries, {
			deliver: async (session, delivery, context) => {
				const status = async () => (await things.archivedOf({ workspaces: [session] }, context))[0];
				const destination = await status();
				if (destination === undefined) return { kind: "gone" };
				if (destination.archived) throw new Error("sessions: request delivery is waiting for an archived session");

				try {
					return await runtime.value.host.root(
						async (root) => (await root.get(RequestDeliveries, { session })).deliver(delivery, root),
						context,
					);
				} catch (error) {
					// A worker can close as its session is removed. An archive or a temporary close is retryable.
					context.abortSignal?.throwIfAborted();
					if ((await status()) === undefined) return { kind: "gone" };
					throw error;
				}
			},
		});
	});
}
