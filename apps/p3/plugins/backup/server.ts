// The backup plugin on the server: its store (`store.ts`) and the doors to it, and the backup target types. The
// owner sets the default, the choices and where backups go (`Backups`); each session's worker sees the result for its
// session (its own choice, else the default) and reports its state (`SessionBackup`). The owner sees how many sessions
// are in each state (`Backups.counts`) and the sessions in one state (`BackupsList`). The target types are a registry
// (`BackupTargets`, `targets.ts`), the folder its first entry (`folder.ts`). A worker streams its store's slots through
// `SessionBackup` to the target (`uploads.ts`). Sessions nobody opens are caught up: their workers started a few at a
// time until each is uploaded once (`catch-up.ts`).

import { admitOwner, constant, defineFacet, forbidden } from "@earendil-works/p3/v1";
import { CatchUp, serveCatchUp } from "./catch-up.ts";
import { Backups, BackupsList, SessionBackup } from "./contract.ts";
import { BackupDevice, serveDevice } from "./device.ts";
import { serveFolderTarget } from "./folder.ts";
import { BackupStore, serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";
import { serveUploads, Uploads } from "./uploads.ts";

/** How many sessions the owner's list loads at a time. */
const PAGE = 50;

export default defineFacet((host) => {
	serveDevice(host);
	serveTargets(host);
	serveFolderTarget(host);
	serveStore(host);
	serveUploads(host);
	serveCatchUp(host);

	host.serve(
		Backups,
		(_params, _principal, _admitted, self) => {
			const store = self.get(BackupStore, {});
			return {
				defaultEnabled: store.defaultEnabled,
				target: store.target,
				server: constant(null),
				counts: store.counts,
				setDefault: (on, ctx) => store.setDefault(on, ctx),
				setSession: (args, ctx) => store.setSession(args, ctx),
				setTarget: (choice, ctx) => store.setTarget(choice, ctx),
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		BackupsList,
		({ state }, _principal, _admitted, self) => {
			const list = self.list("sessions", [[self.get(BackupStore, {}).states.inState, { state }]], { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitOwner },
	);

	host.serve(SessionBackup, (_params, principal, self) => {
		if (principal.kind !== "worker") throw forbidden("backup: a session's worker only");
		const store = self.get(BackupStore, {});
		const uploads = self.get(Uploads, {});
		const device = self.get(BackupDevice, {});
		const catchUp = self.get(CatchUp, {});
		const own = self.liveQuery(store.choices.one, { session: principal.session }, { first: 1 });
		// The session is the worker's own, never an argument: a worker uploads only its own store.
		const session = principal.session;
		return {
			enabled: self.derive([own, store.defaultEnabled], ([{ rows }, byDefault]) => rows[0]?.enabled ?? byDefault),
			device: device.device,
			target: self.derive([store.target], ([chosen]) => chosen?.id ?? null),
			report: async ({ status, target }, ctx) => {
				await store.report({ session, status }, ctx);
				await catchUp.reported({ session, status, ...(target === undefined ? {} : { target }) }, ctx);
				return null;
			},
			begin: (slot, ctx) => uploads.begin({ session, ...slot }, ctx),
			append: (chunk, ctx) => uploads.append({ session, ...chunk }, ctx),
			finish: (args, ctx) => uploads.finish({ session, ...args }, ctx),
			abort: (args, ctx) => uploads.abort({ session, ...args }, ctx),
			describe: (args, ctx) => uploads.describe({ session, ...args }, ctx),
		};
	});
});
