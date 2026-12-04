// The team store: the message of the day's text (keyed by its thing) and the install's team settings (one row).
import {
	bool,
	defineTable,
	eq,
	type FacetHost,
	local,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	str,
} from "@earendil-works/p4/v1";

/** The team plugin's rows, their named queries and every write. */
export const TeamStore = local("team.store", {
	version: 1,
	params: {},
	members: {
		/** Message `motd`'s text; none while never set. */
		texts: queries(obj({ text: str() }), { of: obj({ motd: str() }) }),
		/** The install's settings; none while never set. */
		settings: queries(obj({ quietByDefault: bool() }), { all: obj({}) }),
		setText: method(obj({ motd: str(), text: str() })),
		clearText: method(obj({ motd: str() })),
		setQuietByDefault: method(obj({ quiet: bool() })),
	},
});

const Texts = defineTable("team.texts", { version: 1, columns: { motd: str(), text: str() }, key: ["motd"] });
const Settings = defineTable("team.settings", {
	version: 1,
	columns: { id: str(), quietByDefault: bool() },
	key: ["id"],
});

/** Serves `TeamStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(TeamStore, (_params, self) => {
		const texts = self.table(Texts);
		const settings = self.table(Settings);
		return {
			// The key.
			texts: self.queries(
				texts,
				{ map: ({ text }) => ({ text }), reads: ["text"] },
				{
					of: ({ motd }: { motd: string }) => query(Texts).where((row) => eq(row.motd, motd)),
				},
			),
			// One row, keyed "install".
			settings: self.queries(
				settings,
				{ map: ({ quietByDefault }) => ({ quietByDefault }), reads: ["quietByDefault"] },
				{
					all: (_args: Record<string, never>) => query(Settings).where((row) => eq(row.id, "install")),
				},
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
					tx.put(settings, { id: "install", quietByDefault: quiet });
					return null;
				}, ctx),
		};
	});
}
