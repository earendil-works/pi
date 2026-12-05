// The tally kind on the server: its store, its shared counting, its mark, and what a tally is for one caller.
import { defineFacet } from "@earendil-works/p4/v1";
import { serveMarks, thingServer } from "@earendil-works/p4/v1/server";
import { SeenAt, TallyKind } from "./contract.ts";
import { serveCounting, TallyCounting } from "./counting.ts";
import { serveStore, TallyStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveCounting(host);
	serveMarks(host, [SeenAt]);
	thingServer(host, TallyKind, {
		implement: ({ thing, self }) => {
			const store = self.get(TallyStore, {});
			const counting = self.get(TallyCounting, { tally: thing });
			// Builders: each runs only for a caller granted the member (Read gives all three).
			const row = () => self.liveQuery(store.rows.one, { tally: thing }, { first: 1 });
			return {
				count: () => self.derive([row()], ([{ rows }]) => rows[0]?.count ?? 0),
				goal: () => self.derive([row()], ([{ rows }]) => rows[0]?.goal ?? 0),
				counted: () => counting.counted,
				add: ({ by }, ctx) => counting.add({ by }, ctx),
				setGoal: ({ goal }, ctx) => store.setGoal({ tally: thing, goal }, ctx),
			};
		},
		/** A new tally's start, before the commit that makes it; a throw makes nothing. */
		making: async ({ thing, input }, ctx) => {
			if (input.start === undefined || input.start === 0) return;
			await (await ctx.get(TallyStore, {})).add({ tally: thing, by: input.start }, ctx);
		},
		/** Its row goes with it. The things layer may run this again: `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(TallyStore, {})).clear({ tally: thing }, ctx);
		},
	});
});
