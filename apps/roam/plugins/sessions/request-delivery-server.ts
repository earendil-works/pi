// The Things delivery job reaches a session's worker as the server, after the Things transaction has committed.

import {
	type Context,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, SessionDeliveries, Things } from "@earendil-works/pi-roam/v1/server";
import { QuestionDeliveries, RequestDeliveries } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

export function serveRequestDeliveryBridge(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, sessionsPlugin.id("request-delivery-bridge"), (self) => {
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		const statusOf = async (session: SessionId, context: Context) =>
			(await things.archivedOf({ workspaces: [session] }, context))[0];
		self.contribute(SessionDeliveries, {
			main: async (session, context) => {
				// An archived session takes no end of an elevation, as no card: its end is dropped, and its agents aren't told
				// of it after a restore.
				const destination = await statusOf(session, context);
				if (destination === undefined || destination.archived) return { kind: "gone" };
				const conversation = await runtime.value.host.root(
					async (root) => (await root.get(RequestDeliveries, { session })).main({}, root),
					context,
				);
				return { kind: "main", conversation };
			},
			deliver: async (session, delivery, context) => {
				const status = () => statusOf(session, context);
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
