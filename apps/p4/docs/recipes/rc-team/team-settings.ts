// The install's team settings: an object only owners hold (Chord admits them while they have the owner flag).
import { bool, type FacetHost, method, obj, type P4Principal, Server } from "@earendil-works/p4/v1";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { teamPlugin } from "./plugin.ts";
import { TeamStore } from "./store.ts";

/** Whether new teams start quiet unless asked otherwise; owners read and set it. */
export const TeamSettings = teamPlugin.remote("settings", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { quietByDefault: bool() },
	methods: { setQuietByDefault: method(obj({ quiet: bool() })) },
});

/** Serves `TeamSettings` on `host`, owners only. */
export function serveTeamSettings(host: FacetHost<P4Principal>): void {
	host.serve(
		TeamSettings,
		(_params, _principal, _admitted, self) => {
			const store = self.get(TeamStore, {});
			const row = self.liveQuery(store.settings.all, {}, { first: 1 });
			return {
				quietByDefault: self.derive([row], ([{ rows }]) => rows[0]?.quietByDefault ?? false),
				setQuietByDefault: ({ quiet }, ctx) => store.setQuietByDefault({ quiet }, ctx),
			};
		},
		{ admit: admitOwner },
	);
}
