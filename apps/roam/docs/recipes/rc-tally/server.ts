// The tally kind on the server: its store, its shared counting, its mark, and what a tally is for one caller; the tally
// tools' switches.
import { defineFacet, forbidden } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveMarks, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SeenAt, TALLY_SWITCHES, TallyKind, TallyToolsKind } from "./contract.ts";
import { serveCounting, TallyCounting } from "./counting.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";
import { serveStore, TallyStore } from "./store.ts";

/** The tally tools' switches off, a value per thing. */
const TallySwitches = tallyPlugin.thingValue(TallyToolsKind, "switches", switchesValue(TALLY_SWITCHES));

export default defineFacet((host) => {
	serveStore(host);
	serveCounting(host);
	serveMarks(host, [SeenAt]);
	serveToolSwitches(host, TallyToolsKind, TALLY_SWITCHES, TallySwitches);
	thingServer(host, TallyKind, {
		implement: ({ thing, granted, self }) => {
			const store = self.get(TallyStore, {});
			const counting = self.get(TallyCounting, { tally: thing });
			// Builders: each runs only for a caller granted the member (Read gives all three). Both read the tally's one
			// row: one read, declared by whichever builder runs first.
			const read = () => self.liveQuery(store.rows.one, { tally: thing }, { first: 1 });
			let row: ReturnType<typeof read> | undefined;
			const theRow = () => {
				row ??= read();
				return row;
			};
			return {
				count: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.count ?? 0),
				goal: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.goal ?? 0),
				counted: () => counting.counted,
				add: async ({ by }, ctx) => {
					// Many is the caller's at the place they hold the tally through: `granted` is that place's.
					if (by > 1 && !granted.has("many")) {
						throw forbidden("tally: counting more than one needs Many here", {
							message: messages.message("oneAtATime"),
						});
					}
					return counting.add({ by }, ctx);
				},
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
