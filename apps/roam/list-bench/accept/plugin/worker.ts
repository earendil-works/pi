// The worker's side of `BenchChat`, through the session's open harness.

import { allow, constant, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { LiveDoc, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { BenchChat } from "./contract.ts";

type Written = {
	readonly entries: readonly { readonly kind: string; readonly data?: never; readonly model?: never }[];
	readonly live?: Readonly<Record<string, unknown>>;
};

/** What of `pi.live` the bench writes. */
const LIVE = ["run", "generation", "tools"] as const;

export default defineFacet((host) => {
	host.serve(
		BenchChat,
		(_params, _principal, _admitted, self) => {
			const open = self.registry(SessionHarness);
			return {
				write: async ({ json }, ctx) => {
					const { entries, live } = JSON.parse(json) as Written;
					const harness = (await until(open, (value) => value !== undefined, ctx))!.durable;
					await harness.commit(async (tx) => {
						for (const { kind, data, model } of entries)
							await tx.appendEntry(ROOT_CONVERSATION_ID, { kind, ...(data === undefined ? {} : { data }), ...(model === undefined ? {} : { model }) });
						if (live === undefined) return;
						const now = (await tx.doc(LiveDoc, ROOT_CONVERSATION_ID)) as Record<string, unknown>;
						for (const name of LIVE) {
							if (live[name] === undefined) delete now[name];
							else now[name] = live[name];
						}
					}, ctx);
					return null;
				},
			};
		},
		{ admit: () => constant(allow({})) },
	);
});
