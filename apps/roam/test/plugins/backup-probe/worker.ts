// The probe's worker facet: `BackupProbe` for the server only, over the probe's store, which commits one row per call
// into the session's store.

import { allow, constant, defineFacet, deny, int, method } from "@earendil-works/pi-roam/v1";
import { BackupProbe } from "./contract.ts";
import { backupProbePlugin } from "./plugin.ts";

/** The rows the test writes. */
const Rows = backupProbePlugin.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });

/** The probe's store on the worker: `write` commits row `n`. */
const ProbeStore = backupProbePlugin.local("store", { version: 1, params: {}, members: { write: method(int()) } });

export default defineFacet((host) => {
	host.serve(ProbeStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			write: (n, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { n });
					return null;
				}, ctx),
		};
	});
	host.serve(
		BackupProbe,
		(_params, _principal, _admitted, self) => {
			const store = self.get(ProbeStore, {});
			return { write: (n, ctx) => store.write(n, ctx) };
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("backup probe: the server only")),
		},
	);
});
