// Persisted placements of a request entry and its first settlement in the asking conversation.

import {
	type Ctx,
	type JobHandle,
	obj,
	type P4Principal,
	SessionId,
	type Static,
	type StoreSelf,
	type Tx,
	until,
} from "@earendil-works/p4/v1";
import { SessionDeliveries } from "./contract.server.ts";
import { CHAINED, chainOnRestartLimit, passCrashGate, RetryState, retrying } from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";
import { QuestionDelivery, SessionRequestDelivery, type SessionRequestDeliveryResult } from "./request-contract.ts";

const DeliveryArgsV1 = obj({ session: SessionId, delivery: QuestionDelivery, ...CHAINED });
const DeliveryArgs = obj({ session: SessionId, delivery: SessionRequestDelivery, ...CHAINED });
type DeliveryArgs = Static<typeof DeliveryArgs>;

const RequestDeliveryJob = thingsPlugin.job("deliver-request", {
	version: 2,
	args: DeliveryArgs,
	result: obj({}),
	accepts: { 1: { args: (old: Static<typeof DeliveryArgsV1>) => old, result: (old: Record<string, never>) => old } },
	state: RetryState,
	persist: { resume: "rerun" },
});

function deliveryKey({ delivery }: DeliveryArgs): string {
	const key = `${delivery.kind}:${delivery.request}`;
	return delivery.kind === "card" || delivery.kind === "notice" ? `${key}:${delivery.conversation}` : key;
}

/** Enqueues in the Things transaction. Contact and acknowledgement run after its commit. */
export type RequestDeliveries = {
	start(tx: Tx, session: SessionId, delivery: SessionRequestDelivery): void;
};

/** Routes each persisted delivery, retrying the same submission until its acknowledgement is committed in Things. */
export function serveRequestDeliveries(
	self: StoreSelf<P4Principal>,
	store: {
		incarnation(): string;
		available(args: DeliveryArgs, ctx: Ctx<P4Principal>): Promise<boolean>;
		acknowledge(args: DeliveryArgs, result: SessionRequestDeliveryResult, ctx: Ctx<P4Principal>): Promise<void>;
	},
): RequestDeliveries {
	const bridge = self.registry(SessionDeliveries);
	const job: JobHandle<DeliveryArgs, unknown, unknown> = self.job(RequestDeliveryJob, {
		run: async (args, ctx) => {
			await passCrashGate(
				args.crashedIn,
				async (gate) => {
					const last = bridge.value;
					await until(bridge, (current) => current !== last, gate);
				},
				ctx,
			);
			await retrying(
				"things: deliver request to its asking conversation",
				async (once) => {
					if (!(await store.available(args, once))) return;
					const route = (await until(bridge, (current) => current !== undefined, once))!;
					// The bridge can be absent until after retention purged the request.
					if (!(await store.available(args, once))) return;
					await store.acknowledge(args, await route.deliver(args.session, args.delivery, once), once);
				},
				ctx,
			);
			return {};
		},
		finish: chainOnRestartLimit(() => job, deliveryKey, store.incarnation),
	});
	return {
		start: (tx, session, delivery) => {
			const args = { session, delivery };
			tx.start(job, args, { key: deliveryKey(args) });
		},
	};
}
