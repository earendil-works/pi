// The settings follower on a session's worker (target §9, "Models and locations: one writer"; §19): `OwnAgent`'s
// settings as the harness takes them (`SessionSettings`, this facet's one contribution): the defaults for new top-level
// conversations and each conversation's own choices by key (a set compaction gives the field, its `null` included, so a
// clear applies at a worker's first follow too; one never set leaves it out, so an inherited compaction stays), each
// entry the object the server's value holds, kept while unchanged. `ended` once `OwnAgent` is denied: the session is no
// workspace of the World (archived or removed), so its work ends, keeping the choices last followed; admitted again
// (restored), it follows them again. `undefined` until the agent thing's row is there and its settings are known.

import {
	contribute,
	type FacetHost,
	type P4Principal,
	type Reference,
	type RefState,
	untilAborted,
} from "@earendil-works/p4/v1";
import { SessionSettings, type SessionSettings as Settings, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { type FollowedSettings, OwnAgent } from "./contract.ts";

/** No choices (the work ended before any were known). */
const NOTHING_CHOSEN: Settings = { ended: false, model: null, location: null, conversations: new Map() };

/** Serves the settings follower on `host`. */
export function serveSettings(host: FacetHost<P4Principal>): void {
	contribute(host, "sessions.settings", (self) => {
		const runtime = self.registry(WorkerRuntime);
		const published = self.writable<Settings | undefined>(undefined);
		self.contribute(SessionSettings, published);
		/** The settings last followed while admitted (what an ended session keeps). */
		let followed: Settings | undefined;
		/** The server's value they were made from: an unchanged one makes no new settings. */
		let from: FollowedSettings | null | undefined;
		const publish = (own: Reference<typeof OwnAgent>, state: RefState) => {
			if (state.kind === "live") {
				const value = own.settings.value;
				if (value !== from) {
					from = value;
					followed = value === null ? undefined : settingsOf(value);
				}
				published.set(followed);
			} else if (state.kind === "failed" && state.cause.kind === "denied") {
				published.set({ ...(followed ?? NOTHING_CHOSEN), ended: true });
			}
		};
		// `OwnAgent` is held here, not declared: the contribution stands from the facet's load (the harness waits on it).
		self.onLive(async (ctx) => {
			const own = runtime.value.host.hold(OwnAgent, { session: runtime.value.session }, ctx);
			const states = await own.state.watch(ctx);
			const values = await own.settings.watch(ctx);
			try {
				publish(own, states.value);
				states.start(async (call) => {
					if (call.kind === "value") publish(own, call.value);
				});
				// A denied reference's member gets one failed call: its state says what that means.
				values.start(async () => publish(own, own.state.value));
				await untilAborted(ctx);
			} finally {
				await Promise.all([states.stop(), values.stop()]);
				own.release();
			}
		});
	});
}

/** The harness's settings of the server's `value`: each conversation's entry by key, the server's own object. */
function settingsOf({ model, location, conversations }: FollowedSettings): Settings {
	return {
		ended: false,
		model,
		location,
		conversations: new Map(conversations.map((entry) => [entry.conversation, entry])),
	};
}
