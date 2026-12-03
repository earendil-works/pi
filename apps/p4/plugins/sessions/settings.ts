// The settings follower on a session's worker (target §9, "Models and locations: one writer"; §19): `OwnAgent`'s
// settings and choices as the harness takes them (`SessionSettings`, this facet's one contribution): the defaults for
// new top-level conversations (`settings`) and each conversation's own choices by key (`choices`, a whole list: a set
// compaction gives the field, its `null` included, so a clear applies at a worker's first follow too; one never set
// leaves it out, so an inherited compaction stays). The choices' map is made again only when the list changes, so a
// change of the defaults alone keeps it and the harness applies no conversation's entry again. `ended` once `OwnAgent`
// is denied: the session is no workspace of the World (archived or removed), so its work ends, keeping the choices last
// followed; admitted again (restored), it follows them again. `undefined` until the agent thing's row is there and
// both are known.

import {
	contribute,
	type FacetHost,
	type P4Principal,
	type Reference,
	type RefState,
	untilAborted,
} from "@earendil-works/p4/v1";
import { SessionSettings, type SessionSettings as Settings, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { type ConversationSetting, type FollowedSettings, OwnAgent } from "./contract.ts";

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
		/** The server's defaults and choices they were made from: unchanged ones make no new settings. */
		let from: FollowedSettings | null | undefined;
		let chosen: readonly ConversationSetting[] | undefined;
		/** The choices by conversation, made again only from new `chosen` rows. */
		let conversations: Settings["conversations"] = new Map();
		const publish = (own: Reference<typeof OwnAgent>, state: RefState) => {
			if (state.kind === "live") {
				const value = own.settings.value;
				const rows = own.choices.value.rows;
				if (value !== from || rows !== chosen) {
					if (rows !== chosen) conversations = new Map(rows.map((entry) => [entry.conversation, entry]));
					from = value;
					chosen = rows;
					followed =
						value === null
							? undefined
							: { ended: false, model: value.model, location: value.location, conversations };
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
			// The choices are a list: sent only while followed.
			const members = [await own.settings.watch(ctx), await own.choices.watch(ctx)];
			try {
				publish(own, states.value);
				states.start(async (call) => {
					if (call.kind === "value") publish(own, call.value);
				});
				// A denied reference's member gets one failed call: its state says what that means.
				for (const member of members) member.start(async () => publish(own, own.state.value));
				await untilAborted(ctx);
			} finally {
				await Promise.all([states.stop(), ...members.map((member) => member.stop())]);
				own.release();
			}
		});
	});
}
