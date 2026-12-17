// The Things delivery job reaches a session's worker as the server, after the Things transaction has committed.

import { contribute, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { ServerRuntime, SessionDeliveries, Things } from "@earendil-works/p4/v1/server";
import { QuestionDeliveries, RequestDeliveries } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

export function serveRequestDeliveryBridge(host: FacetHost<P4Principal>): void {
	contribute(host, sessionsPlugin.id("request-delivery-bridge"), (self) => {
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		self.contribute(SessionDeliveries, {
			deliver: async (session, delivery, context) => {
				const status = async () => (await things.archivedOf({ workspaces: [session] }, context))[0];
				const question = delivery.kind === "raised" || delivery.kind === "settled";
				const gone = (destination: Awaited<ReturnType<typeof status>>) =>
					destination === undefined || (destination.archived && !question);
				const destination = await status();
				if (gone(destination)) return { kind: "gone" };
				if (destination?.archived) throw new Error("sessions: request delivery is waiting for an archived session");

				try {
					return await runtime.value.host.root(async (root) => {
						// The original wire still works with a worker serving version 1.
						if (question) return (await root.get(QuestionDeliveries, { session })).deliver(delivery, root);
						return (await root.get(RequestDeliveries, { session })).deliver(delivery, root);
					}, context);
				} catch (error) {
					// A worker can close as its session departs. A temporary close is retryable.
					context.abortSignal?.throwIfAborted();
					if (gone(await status())) return { kind: "gone" };
					throw error;
				}
			},
		});
	});
}
