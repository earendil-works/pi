// The harness plugin on the server: the agent tools interface registered with the things layer (`thingInterface`,
// target §7), and the code mode kind served (`thingServer`, target §4) over its store.

import { defineFacet } from "@earendil-works/p4/v1";
import { thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { AgentToolsV1 } from "./agent-tools-interface.ts";
import { CodemodeKind } from "./codemode-kind.ts";
import { CodemodeStore, FIRST_ROW, serveCodemodeStore } from "./codemode-store.ts";

export default defineFacet((host) => {
	thingInterface(host, AgentToolsV1);
	serveCodemodeStore(host);
	thingServer(host, CodemodeKind, {
		implement: ({ thing: codemode, self }) => {
			const store = self.get(CodemodeStore, {});
			// Each value a live query of the row of its own, made only for a caller given that value.
			const row = () =>
				self.derive(
					[self.liveQuery(store.rows.ofCodemode, { codemode }, { first: 1 })],
					([{ rows: found }]) => found[0] ?? FIRST_ROW,
				);
			return {
				enabled: () => self.derive([row()], ([{ enabled }]) => enabled),
				maxOutputTokens: () => self.derive([row()], ([{ maxOutputTokens }]) => maxOutputTokens),
				switchCodemode: ({ on }, ctx) => store.switchCodemode({ codemode, on }, ctx),
				configure: (change, ctx) => store.configure({ codemode, change }, ctx),
			};
		},
		making: async ({ thing: codemode, input }, ctx) => {
			await (await ctx.get(CodemodeStore, {})).set(
				{
					codemode,
					enabled: input.enabled ?? FIRST_ROW.enabled,
					maxOutputTokens: input.maxOutputTokens ?? FIRST_ROW.maxOutputTokens,
				},
				ctx,
			);
		},
		deleted: async (codemode, ctx) => {
			await (await ctx.get(CodemodeStore, {})).remove({ codemode }, ctx);
		},
	});
});
