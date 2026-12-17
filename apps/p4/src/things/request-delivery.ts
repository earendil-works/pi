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
import {
	RequestDeliveryReference,
	type SessionRequestDelivery,
	type SessionRequestDeliveryResult,
} from "./request-contract.ts";

const DeliveryArgs = obj({ session: SessionId, delivery: RequestDeliveryReference, ...CHAINED });
type DeliveryArgs = Static<typeof DeliveryArgs>;

const RequestDeliveryJob = thingsPlugin.job("place-request", {
	version: 1,
	args: DeliveryArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

// v1/v2 included the answer in the arguments. Declare but do not accept those versions so Chord exposes their
// blocked records without invoking them. A reload adapter would leave the original arguments on disk.
const RetiredDeliveryJob = thingsPlugin.job("deliver-request", {
	version: 3,
	args: obj({}),
	result: obj({}),
	persist: { resume: "rerun" },
});

function deliveryKey({ delivery }: DeliveryArgs): string {
	const key = `${delivery.kind}:${delivery.request}`;
	return delivery.kind === "card" || delivery.kind === "notice" ? `${key}:${delivery.conversation}` : key;
}

/** Enqueues in the Things transaction. Contact and acknowledgement run after its commit. */
export type RequestDeliveries = {
	start(tx: Tx, session: SessionId, delivery: RequestDeliveryReference): void;
};

/** Routes each persisted delivery, retrying the same submission until its acknowledgement is committed in Things. */
export function serveRequestDeliveries(
	self: StoreSelf<P4Principal>,
	store: {
		incarnation(): string;
		available(args: DeliveryArgs, ctx: Ctx<P4Principal>): Promise<boolean>;
		resolve(args: DeliveryArgs, ctx: Ctx<P4Principal>): Promise<SessionRequestDelivery | undefined>;
		acknowledge(args: DeliveryArgs, result: SessionRequestDeliveryResult, ctx: Ctx<P4Principal>): Promise<void>;
		requeue(deliveries: RequestDeliveries, ctx: Ctx<P4Principal>): Promise<void>;
	},
): RequestDeliveries {
	const bridge = self.registry(SessionDeliveries);
	const chain = chainOnRestartLimit<DeliveryArgs>(() => job, deliveryKey, store.incarnation);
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
					// Resolve the reference only after the bridge comes back, which can be after retention purged it.
					const delivery = await store.resolve(args, once);
					if (delivery === undefined) return;
					// A bridge failure must not copy the wire answer into the job's persisted retry error.
					let result: SessionRequestDeliveryResult;
					try {
						result = await route.deliver(args.session, delivery, once);
					} catch (error) {
						if (delivery.kind === "settled" && delivery.answer !== undefined)
							throw new Error("Question reply placement failed");
						throw error;
					}
					await store.acknowledge(args, result, once);
				},
				ctx,
			);
			return {};
		},
		finish: chain,
	});
	const deliveries: RequestDeliveries = {
		start: (tx, session, delivery) => {
			const args = { session, delivery };
			tx.start(job, args, { key: deliveryKey(args) });
		},
	};
	const retired = self.job(RetiredDeliveryJob, { run: async () => ({}) });
	// On reload, existing invocations may reach `blocked` after the new declaration goes live.
	self.on(retired.running, async (_change, ctx) => {
		const blocked = retired.running.value.filter(({ version, phase }) => version <= 2 && phase === "blocked");
		if (blocked.length === 0) return;
		// Commit the replacements before dropping the blocked records (and their retry state). If interrupted, starting
		// them again is safe: the jobs and the conversation's submissions both keep their original dedupe keys.
		await store.requeue(deliveries, ctx);
		for (const { id } of blocked) await retired.abort(id, ctx);
	});
	return deliveries;
}
