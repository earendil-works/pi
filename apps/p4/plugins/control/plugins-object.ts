// `pi.control.plugins` on the server (target §21): the owner's live view of plugins and Apply, admitted
// for the owner only (the things plugin's `admitOwner`). Each member follows a value the base keeps
// (`ServerRuntime.plugins`), so nothing is copied per holder and nothing runs while nobody holds the object: it ends
// with its last holder and detaches its observers. Its activation starts the bases' recording, so "restart needed"
// names a base edit before any apply. `apply()` is the base's one apply path, as `p4 apply` is. `restart()` restarts a
// supervised server once its answer is on its way; a server no supervisor starts again refuses it (it would only
// stop). Version 1 is served too: a page from before a restart has no Restart, and binds until it reloads.

import { ChordError, ControlPlugins, constant, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/p4/v1/server";

/** Serves `pi.control.plugins` on `host`. */
export function servePluginsObject(host: FacetHost<P4Principal>): void {
	host.serve(
		ControlPlugins,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const view = () => runtime.value.plugins;
			const discovery = self.follow((observer, ctx) => view().discovery(observer, ctx));
			self.onLive(async () => view().recordBases());
			return {
				plugins: self.derive([discovery], ([rows]) => rows.plugins),
				problems: self.derive([discovery], ([rows]) => rows.problems),
				marks: self.follow((observer, ctx) => view().marks(observer, ctx)),
				failures: self.follow((observer, ctx) => view().failures(observer, ctx)),
				lastApply: self.follow((observer, ctx) => view().lastApply(observer, ctx)),
				supervised: constant(runtime.value.supervised),
				apply: async (_args, ctx) => ({ seq: (await runtime.value.apply(ctx)).record.seq }),
				restart: async () => {
					if (!runtime.value.supervised)
						throw new ChordError({
							code: "unavailable",
							message: "control: no supervisor would start the server again",
						});
					// After this turn: the answer goes out before the close ends the caller's link.
					setImmediate(() => runtime.value.restart());
					return {};
				},
			};
		},
		// Version 1 has the same members but `supervised` and `restart`.
		{ admit: admitOwner, accepts: { 1: {} } },
	);
}
