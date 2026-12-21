// Persisted placements of a request entry and its first settlement in the asking conversation, and of an elevation's
// end in its agents' session.

import {
	type Ctx,
	type JobHandle,
	obj,
	type PiRoamPrincipal,
	SessionId,
	type Static,
	type StoreSelf,
	type Tx,
	until,
} from "@earendil-works/pi-roam/v1";
import { SessionDeliveries } from "./contract.server.ts";
import type { EndConversation } from "./elevation-ends.ts";
import { CHAINED, chainOnRestartLimit, passCrashGate, RetryState, retrying } from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";
import {
	RequestDeliveryReference,
	type SessionRequestDelivery,
	type SessionRequestDeliveryResult,
} from "./request-contract.ts";

const DeliveryArgs = obj({ session: SessionId, delivery: RequestDeliveryReference, ...CHAINED });
type DeliveryArgs = Static<typeof DeliveryArgs>;

// 2: an elevation's end (`kind: "elevation"`, its row in `ElevationEnds`). A run of version 1 holds one of the kinds
// version 1 had, each still taken with the same fields, so its adapter is the identity (nothing for a test to map).
const RequestDeliveryJob = thingsPlugin.job("place-request", {
	version: 2,
	args: DeliveryArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
	accepts: { 1: { args: (old) => old as DeliveryArgs, result: (old) => old as Record<string, never> } },
});

// v1/v2 included the answer in the arguments. Declare but do not accept those versions so Chord exposes their
// blocked records without invoking them. A reload adapter would leave the original arguments on disk.
const RetiredDeliveryJob = thingsPlugin.job("deliver-request", {
	version: 3,
	args: obj({}),
	result: obj({}),
	persist: { resume: "rerun" },
});

function deliveryKey({ session, delivery }: DeliveryArgs): string {
	if (delivery.kind === "elevation") return `elevation:${session}:${delivery.id}`;
	const key = `${delivery.kind}:${delivery.request}`;
	return delivery.kind === "card" || delivery.kind === "notice" ? `${key}:${delivery.conversation}` : key;
}

/** Enqueues in the Things transaction. Contact and acknowledgement run after its commit. */
export type RequestDeliveries = {
	start(tx: Tx, session: SessionId, delivery: RequestDeliveryReference): void;
};

/** Routes each persisted delivery, retrying the same submission until its acknowledgement is committed in Things. */
export function serveRequestDeliveries(
	self: StoreSelf<PiRoamPrincipal>,
	store: {
		incarnation(): string;
		available(args: DeliveryArgs, ctx: Ctx<PiRoamPrincipal>): Promise<boolean>;
		/** Whether elevation end `id` has its conversation chosen (`ElevationEnds.conversation`), or is told already. */
		chosen(id: string, ctx: Ctx<PiRoamPrincipal>): Promise<EndConversation>;
		/** Elevation end `id`'s conversation: the one chosen before, else `chosen` (kept); none for one told already. */
		choose(id: string, chosen: string, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined>;
		resolve(args: DeliveryArgs, ctx: Ctx<PiRoamPrincipal>): Promise<SessionRequestDelivery | undefined>;
		acknowledge(args: DeliveryArgs, result: SessionRequestDeliveryResult, ctx: Ctx<PiRoamPrincipal>): Promise<void>;
		requeue(deliveries: RequestDeliveries, ctx: Ctx<PiRoamPrincipal>): Promise<void>;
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
					// An elevation's end goes to the session's main as it is at its first try, kept for every retry: a main
					// changed between two tries must not place it twice.
					const end = args.delivery.kind === "elevation" ? await store.chosen(args.delivery.id, once) : undefined;
					if (end?.kind === "told") return;
					if (args.delivery.kind === "elevation" && end?.kind === "unchosen") {
						const main = await route.main(args.session, once);
						if (main.kind === "gone") {
							await store.acknowledge(args, main, once);
							return;
						}
						if ((await store.choose(args.delivery.id, main.conversation, once)) === undefined) return;
					}
					// Resolve the reference only after the bridge comes back, which can be after the request went with its workspace.
					const delivery = await store.resolve(args, once);
					if (delivery === undefined) return;
					// A bridge failure must not copy the wire answer into the job's persisted retry error.
					let result: SessionRequestDeliveryResult;
					try {
						result = await route.deliver(args.session, delivery, once);
					} catch (error) {
						if (delivery.kind === "settled" && delivery.answer !== undefined)
							throw new Error("Question reply placement failed");
						if (delivery.kind === "wake" && delivery.result !== undefined)
							throw new Error("request wake placement failed");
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
