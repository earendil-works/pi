// The backup plugin on the server: its store (`store.ts`) and the doors to it, and the kinds of backup target. The
// owner sets the default, the choices and where backups go (`Backups`); each session's worker sees the result for its
// session (its own choice, else the default) and reports its state (`SessionBackup`). The owner sees how many sessions
// are in each state (`Backups.counts`) and the sessions in one state (`BackupsList`). The kinds of target are a
// registry (`BackupTargets`, `targets.ts`), the folder its first entry (`folder.ts`). Uploads come later.

import { admitOwner, BACKGROUND_CONTEXT, constant, contribute, defineFacet, forbidden } from "@earendil-works/p3/v1";
import { MachineHosts, ServerRuntime } from "@earendil-works/p3/v1/server";
import { Backups, BackupsList, SessionBackup } from "./contract.ts";
import { deviceId } from "./device.ts";
import { folderTarget } from "./folder.ts";
import { BackupStore, serveStore } from "./store.ts";
import { BackupTargets } from "./targets.ts";

/** How many sessions the owner's list loads at a time. */
const PAGE = 50;

export default defineFacet((host) => {
	host.serve(BackupTargets, {
		// The first by plugin name wins a kind's name, as for machine types.
		compose: (table) => {
			const byName = new Map<string, (typeof table)[number]>();
			for (const item of table) if (!byName.has(item.value.type)) byName.set(item.value.type, item);
			return byName;
		},
	});
	contribute(host, "backup.folder-target", (self) => {
		const hosts = self.registry(MachineHosts);
		const { dataDir } = self.registry(ServerRuntime).value;
		let device: Promise<string> | undefined;
		// Shared by every open after the first: no caller's cancel ends it; a failure is tried again by the next.
		const ownDevice = () => {
			if (device !== undefined) return device;
			const made = deviceId(dataDir, BACKGROUND_CONTEXT);
			device = made;
			made.catch(() => {
				if (device === made) device = undefined;
			});
			return made;
		};
		self.contribute(
			BackupTargets,
			folderTarget((machine, ctx) => hosts.value(machine, ctx), ownDevice),
		);
	});
	serveStore(host);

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
		const own = self.liveQuery(store.choices.one, { session: principal.session }, { first: 1 });
		return {
			enabled: self.derive([own, store.defaultEnabled], ([{ rows }, byDefault]) => rows[0]?.enabled ?? byDefault),
			report: ({ status }, ctx) => store.report({ session: principal.session, status }, ctx),
		};
	});
});
