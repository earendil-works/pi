// This device's forward carrier (`ForwardCarriers`, `/v1/server/ports`): the forwards kept in this plugin's store
// (`device-forwards.ts`), carried on this Pi's host link to Radius's relay (`remote-link.ts`). It can forward while the
// Pi is signed in to Radius and remote access is on (the Radius thing's switch); otherwise its forwards are still
// listed, and closed or made private, but none opens. A forward's addresses are the relay's templates with its id
// (`relay-origins.ts`), unknown until a link that named them connected. p4's own port is never forwarded.

import { invalid, type Reference, type Watchable } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { Forward, MachineForwards } from "@earendil-works/p4/v1/ports";
import type { ForwardCarrier } from "@earendil-works/p4/v1/server/ports";
import type { DeviceForwardsStore, StoredForward } from "./device-forwards.ts";
import { messages } from "./messages.ts";
import { originFor, type RemoteOrigins } from "./relay-origins.ts";

/** What the carrier works with: the forwards as the ports plugin sees them, the store, the origins, p4's port. */
export type DeviceParts = {
	readonly forwards: Watchable<MachineForwards>;
	readonly store: Reference<typeof DeviceForwardsStore>;
	/** p4's own port, once it listens. */
	port(): number | undefined;
	/** The forwards' origins as the relay last named them. */
	origins(): RemoteOrigins;
};

/** This device's carrier over `parts`. */
export function deviceCarrier(parts: DeviceParts): ForwardCarrier {
	const { forwards, store } = parts;
	return {
		kind: ThisDevice.name,
		follow: async (_machine, observer, context) => {
			// Ended with the follow's context, or by its detach.
			const watch = await forwards.watch(context);
			watch.start(async (call, ctx) => observer.advance(call, ctx));
			return { value: watch.value, detach: () => void watch.stop() };
		},
		read: async () => forwards.value,
		open: async (_machine, { port, opened, ...change }, context) => {
			const { status } = forwards.value;
			if (status.kind === "unavailable") {
				throw invalid("args", `radius: this device can't forward ports now: ${status.problem.details}`, {
					message: status.problem.message,
				});
			}
			if (port === parts.port()) throw ownPort(port);
			return forwardOf(await store.open({ port, opened, ...change }, context), parts.origins());
		},
		setPublic: async (_machine, request, context) =>
			forwardOf(await store.setPublic(request, context), parts.origins()),
		close: async (_machine, forward, context) => {
			await store.close({ forward }, context);
		},
	};
}

/** Stored forward `row` as everyone sees it, its addresses made from `origins`. */
export function forwardOf(row: StoredForward, origins: RemoteOrigins): Forward {
	return {
		...row,
		url: originFor(origins.forward, row.forward),
		publicUrl: row.public ? originFor(origins.publicForward, row.forward) : null,
	};
}

/** The refusal of p4's own port. */
function ownPort(port: number) {
	return invalid("args", `radius: port ${port} is this Pi's own and is never forwarded`, {
		message: messages.message("ownPort", port),
	});
}
