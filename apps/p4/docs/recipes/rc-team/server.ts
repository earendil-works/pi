// The team plugin on the server: its store, the team workspace kind's hook, the hub, the sessions Selection, the
// message of the day, the owners' settings.
import { defineFacet } from "@earendil-works/p4/v1";
import { serveSelections, thingServer, workspaceServer } from "@earendil-works/p4/v1/server";
import { Hub, MotdKind, Team, TeamSessions } from "./contract.ts";
import { serveStore, TeamStore } from "./store.ts";
import { serveTeamSettings } from "./team-settings.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveTeamSettings(host);
	serveSelections(host, [TeamSessions]);
	workspaceServer(host, Team, {
		/** Before the team's commit: a quiet team starts with things from above hidden (written in the same commit). */
		making: async ({ input }) => (input.quiet === true ? { showsThings: false } : {}),
	});
	workspaceServer(host, Hub, {}); // no hooks: registered, so it can be made
	thingServer(host, MotdKind, {
		implement: ({ thing, self }) => {
			const store = self.get(TeamStore, {});
			return {
				text: () =>
					self.derive(
						[self.liveQuery(store.texts.one, { motd: thing }, { first: 1 })],
						([{ rows }]) => rows[0]?.text ?? "",
					),
				setText: ({ text }, ctx) => store.setText({ motd: thing, text }, ctx),
			};
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(TeamStore, {})).clearText({ motd: thing }, ctx);
		},
	});
});
