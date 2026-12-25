// The team plugin on the server: its store, the team workspace kind's hook, the hub (opening with the hub app), the
// Selections of sessions and documents, the message of the day, the owners' settings.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Hub, HubApp, MotdKind, Team, TeamDocuments, TeamSessions } from "./contract.ts";
import { serveStore, TeamStore } from "./store.ts";
import { serveTeamSettings } from "./team-settings.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveTeamSettings(host);
	serveSelections(host, [TeamSessions, TeamDocuments]);
	workspaceServer(host, Team, {
		/**
		 * Before the team's commit: a quiet team starts with things from above hidden (written in the same commit); asked
		 * neither way, the owners' setting decides (`TeamSettings`).
		 */
		making: async ({ input }, ctx) => {
			const store = await ctx.get(TeamStore, {});
			try {
				return (input.quiet ?? store.quietByDefault.value) ? { showsThings: false } : {};
			} finally {
				store.release();
			}
		},
	});
	/** A hub opens with the hub app from its first commit: it and the teams below draw in it (Settings may change it). */
	workspaceServer(host, Hub, { making: async () => ({ opensWith: { kind: "app", app: HubApp } }) });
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
