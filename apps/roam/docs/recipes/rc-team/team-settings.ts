// The install's team settings: an object only owners hold (Chord admits them while they have the owner flag).
import { bool, type FacetHost, method, obj, type PiRoamPrincipal, Server } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { teamPlugin } from "./plugin.ts";
import { TeamStore } from "./store.ts";

/** Whether new teams start quiet unless asked otherwise (`making`, `server.ts`, reads it); owners read and set it. */
export const TeamSettings = teamPlugin.remote("settings", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { quietByDefault: bool() },
	methods: { setQuietByDefault: method(obj({ quiet: bool() })) },
});

/** Serves `TeamSettings` on `host`, owners only. */
export function serveTeamSettings(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TeamSettings,
		(_params, _principal, _admitted, self) => {
			const store = self.get(TeamStore, {});
			return {
				quietByDefault: store.quietByDefault,
				setQuietByDefault: ({ quiet }, ctx) => store.setQuietByDefault({ quiet }, ctx),
			};
		},
		{ admit: admitOwner },
	);
}
