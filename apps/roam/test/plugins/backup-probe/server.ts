// The probe's server facet: a carry-over of a restore (`RestoreCarryOvers`) over one text the test sets on the new Pi
// (`CarryProbe.set`): exported before the restore is staged, and applied on the restored Pi after the restart, where the
// test reads it (`CarryProbe.applied`).

import { contribute, defineFacet, method, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/pi-roam/v1/server/backup";
import { CarryProbe } from "./contract.ts";
import { backupProbePlugin } from "./plugin.ts";

/** The text set to carry (`slot` `"set"`) and the one applied (`slot` `"applied"`). */
const Texts = backupProbePlugin.table("texts", { version: 1, columns: { slot: str(), text: str() }, key: ["slot"] });

/** The probe's store on the server. */
const TextStore = backupProbePlugin.local("texts", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ slot: str(), text: str() })),
		read: method(obj({ slot: str() }), union([str(), nul()])),
	},
});

export default defineFacet((host) => {
	host.serve(TextStore, (_params, self) => {
		const texts = self.table(Texts);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(texts, row);
					return null;
				}, ctx),
			read: ({ slot }, ctx) => self.tx(async (tx) => (await tx.get(texts, { slot }))?.text ?? null, ctx),
		};
	});
	host.serve(CarryProbe, (_params, self) => {
		const store = self.get(TextStore, {});
		return {
			set: (text, ctx) => store.put({ slot: "set", text }, ctx),
			applied: (_args, ctx) => store.read({ slot: "applied" }, ctx),
		};
	});
	contribute(host, backupProbePlugin.id("carry-over"), (self) => {
		const store = self.get(TextStore, {});
		self.contribute(RestoreCarryOvers, [
			restoreCarryOver(str(), {
				name: backupProbePlugin.id("text"),
				stage: "sign-ins",
				exported: (ctx) => store.read({ slot: "set" }, ctx),
				apply: async (text, ctx) => {
					await store.put({ slot: "applied", text }, ctx);
				},
			}),
		]);
	});
});
