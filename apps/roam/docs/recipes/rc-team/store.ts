// The team store: the message of the day's text (keyed by its thing) and the install's team settings (one row), which
// server code reads as state (`quietByDefault`: the team kind's `making`, the owners' `TeamSettings`).
import {
	bool,
	eq,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { MotdId } from "./contract.ts";
import { teamPlugin } from "./plugin.ts";

/** The team plugin's rows, their named queries and every write. */
export const TeamStore = teamPlugin.local("store", {
	// 2: `quietByDefault` state, not a named query of the settings' row.
	version: 2,
	params: {},
	members: {
		/** Message `motd`'s text; none while never set. */
		texts: queries(obj({ text: str() }), { one: obj({ motd: MotdId }) }),
		/** Whether new teams start quiet unless asked otherwise (false while never set). */
		quietByDefault: bool(),
		setText: method(obj({ motd: MotdId, text: str() })),
		clearText: method(obj({ motd: MotdId })),
		setQuietByDefault: method(obj({ quiet: bool() })),
	},
});

const Texts = teamPlugin.table("texts", { version: 1, columns: { motd: MotdId, text: str() }, key: ["motd"] });
// The key column was `id` until the typed-ids pass renamed it here in place: a recipe is never installed, so no store
// holds the old name. A real plugin renames a column with a new version (`evolveTable`) and a test that opens a store
// the old version wrote (data.md, "The test every change needs").
const Settings = teamPlugin.table("settings", {
	version: 1,
	columns: { slot: str(), quietByDefault: bool() },
	key: ["slot"],
});

/** Serves `TeamStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TeamStore, (_params, self) => {
		const texts = self.table(Texts);
		const settings = self.table(Settings);
		return {
			// The key.
			texts: self.queries(
				texts,
				{ map: ({ text }) => ({ text }), reads: ["text"] },
				{
					one: ({ motd }: { motd: MotdId }) => query(Texts).where((row) => eq(row.motd, motd)),
				},
			),
			// One row, keyed "install" (the key: one keyed read, live).
			quietByDefault: self.derive(
				[
					self.query(
						settings,
						query(Settings).where((row) => eq(row.slot, "install")),
						1,
					),
				],
				([rows]) => rows[0]?.quietByDefault ?? false,
			),
			setText: ({ motd, text }, ctx) =>
				self.tx(async (tx) => {
					tx.put(texts, { motd, text });
					return null;
				}, ctx),
			clearText: ({ motd }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(texts, { motd });
					return null;
				}, ctx),
			setQuietByDefault: ({ quiet }, ctx) =>
				self.tx(async (tx) => {
					tx.put(settings, { slot: "install", quietByDefault: quiet });
					return null;
				}, ctx),
		};
	});
}
