// The gauge store: each manual meter's level, keyed by its thing.
import { eq, type FacetHost, int, method, obj, type PiRoamPrincipal, queries, query } from "@earendil-works/pi-roam/v1";
import { MeterId } from "./contract.ts";
import { gaugePlugin } from "./plugin.ts";

/** Every manual meter's level, its named query and its writes. */
export const GaugeStore = gaugePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		levels: queries(obj({ level: int() }), { one: obj({ meter: MeterId }) }),
		setLevel: method(obj({ meter: MeterId, level: int() })),
		clear: method(obj({ meter: MeterId })),
	},
});

const Levels = gaugePlugin.table("levels", { version: 1, columns: { meter: MeterId, level: int() }, key: ["meter"] });

/** Serves `GaugeStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(GaugeStore, (_params, self) => {
		const levels = self.table(Levels);
		return {
			// The key.
			levels: self.queries(
				levels,
				{ map: ({ level }) => ({ level }), reads: ["level"] },
				{
					one: ({ meter }: { meter: MeterId }) => query(Levels).where((row) => eq(row.meter, meter)),
				},
			),
			setLevel: ({ meter, level }, ctx) =>
				self.tx(async (tx) => {
					tx.put(levels, { meter, level });
					return null;
				}, ctx),
			clear: ({ meter }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(levels, { meter });
					return null;
				}, ctx),
		};
	});
}
