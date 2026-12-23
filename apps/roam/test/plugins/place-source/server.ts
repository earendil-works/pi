// The place source test plugin's server facet (test code): the control, and the two sources following it. A source
// answers its mode for every place: its folders, a failure, or its end; it tells the control while it is live.
// roam-test: keeps state (the sources' modes; `src/api/v1/testing/kept-servers.ts`)

import {
	type Context,
	defineFacet,
	type FacetHost,
	type FolderPath,
	type FollowObserver,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { PlaceFolders, type PlaceFoldersEntry, type PlaceFoldersSource } from "@earendil-works/pi-roam/v1/server/files";
import { Control, KIND_A, KIND_B, type Mode, SourceA, SourceB } from "./contract.ts";

/** No folders. */
const NONE: Mode = { kind: "folders", folders: [] };

/** Source `a`'s entry, contributed while a test asks. */
const ENTRY_A: PlaceFoldersEntry = { kind: KIND_A, source: SourceA };

export default defineFacet((host, self) => {
	host.serve(Control, (_params, own) => {
		const a = own.writable<Mode>(NONE);
		const b = own.writable<Mode>(NONE);
		const live = own.writable(0);
		const entryA = own.writable<PlaceFoldersEntry | null>(null);
		own.contribute(PlaceFolders, entryA);
		return {
			a: own.derive([a], ([mode]) => mode),
			b: own.derive([b], ([mode]) => mode),
			contributed: own.derive([entryA], ([entry]) => entry !== null),
			live: own.derive([live], ([count]) => count),
			set: async ({ source, mode }) => {
				(source === "a" ? a : b).set(mode);
				return null;
			},
			contribute: async ({ on }) => {
				entryA.set(on ? ENTRY_A : null);
				return null;
			},
			opened: async () => {
				live.set(live.value + 1);
				return null;
			},
			closed: async () => {
				live.set(live.value - 1);
				return null;
			},
		};
	});
	serveSource(host, SourceA, "a");
	serveSource(host, SourceB, "b");
	self.contribute(PlaceFolders, { kind: KIND_B, source: SourceB });
});

/** Serves `Source`, answering the control's mode `which`. */
function serveSource(host: FacetHost<PiRoamPrincipal>, Source: PlaceFoldersSource, which: "a" | "b"): void {
	host.serve(Source, (_params, own) => {
		const control = own.get(Control, {});
		own.open(
			(context) => control.opened({}, context),
			async (_opened, _reason, context) => {
				// At the host's close the control may be gone first: nothing left to count for.
				await control.closed({}, context).catch(() => {});
			},
		);
		return {
			folders: own.follow(async (observer: FollowObserver<unknown>, context: Context) => {
				const watch = await control[which].watch(context);
				const tell = (mode: Mode) => {
					if (mode.kind === "failed")
						observer.advance({ kind: "failed", error: new Error("test: failed") }, context);
					if (mode.kind === "ended") observer.end({ kind: "ended" });
					if (mode.kind === "folders") {
						const value = mode.folders as FolderPath[];
						observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, context);
					}
				};
				watch.start(async (call) => {
					if (call.kind === "value") tell(call.value);
				});
				const now = watch.value;
				// A test's folders are full paths as a machine spells them.
				return {
					value: now.kind === "folders" ? (now.folders as FolderPath[]) : [],
					detach: () => void watch.stop(),
				};
			}),
		};
	});
}
