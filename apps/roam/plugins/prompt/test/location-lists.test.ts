// `followLocation` (`location-lists.ts`) with a keeper and a look of the test's own: a change of the keeper for another
// machine (the location's machine reached as before, its watchers still reporting) looks again at nothing; a report of
// the location's watchers looks again; bound to a place (a person with Read), a folder that is no placed one (a link:
// its path resolves elsewhere) or that is outside the place's folders fails without a look, so Read never lists what a
// link leads to, while Use and the agents look through it with no check; bound to a place, it shows only what it found
// inside the place's folders, filtered again when they change.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type KindName,
	type NativeWatchable,
	type Watchable,
	type Writable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { MachineHost, MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { eventually } from "../../../test/until.ts";
import { ANYWHERE, followLocation, type LookBound, type Looked } from "../location-lists.ts";

/** A value the test sets, watched as Chord's natives are: each new value its own call, never inline. */
class Box<T> implements Writable<T> {
	value: T;
	readonly #listeners = new Set<(value: T) => void>();

	constructor(value: T) {
		this.value = value;
	}

	set(value: T): void {
		this.value = value;
		for (const listener of this.#listeners) queueMicrotask(() => listener(value));
	}

	async watch(_context: Context): ReturnType<NativeWatchable<T>["watch"]> {
		const listeners = this.#listeners;
		const box = this;
		let mine: ((value: T) => void) | undefined;
		const ended = { kind: "stopped" } as const;
		return {
			get value() {
				return box.value;
			},
			start: (listener) => {
				mine = (value) => void listener({ kind: "value", value }, context);
				listeners.add(mine);
			},
			stop: async () => {
				if (mine !== undefined) listeners.delete(mine);
				return ended;
			},
			closed: new Promise(() => {}),
		};
	}
}

/** A find of the test's look. */
type Found = { readonly kind: "found"; readonly n: number; readonly paths?: readonly string[] };

/** A look of the test's own: counted, finding `paths`, its watchers none. */
function counted(paths: readonly string[] = []) {
	const look = {
		looks: 0,
		watch: async () => [],
		look: async (): Promise<Found> => ({ kind: "found", n: ++look.looks, paths }),
		inside: (found: Found, folders: readonly string[]): Found => ({
			...found,
			paths: found.paths?.filter((path) => folders.some((folder) => path.startsWith(`${folder}/`))),
		}),
	};
	return look;
}

/** A place bound whose folders the test sets, watched as a member is: each set its own value call. */
function placeOf(folders: Box<readonly FolderPath[]>): LookBound {
	// The Box watches as a member does, but for its calls' ops (the place's follow reads the value alone).
	return { kind: "place", folders: folders as unknown as Watchable<readonly FolderPath[]> };
}

/**
 * A host of the test's own whose only file call resolves a path as `resolve` says: the look and the watch are the
 * test's too, so nothing else reads it.
 */
function hostResolving(resolve: (path: string) => string): MachineHost {
	const env = { canonicalPath: async (path: string) => ({ ok: true, value: resolve(path) }) };
	return { home: "/home", env } as unknown as MachineHost;
}

describe("following a location", () => {
	it("looks again at a report of its watchers, not at a keeper change for another machine", async () => {
		const host = hostResolving((path) => path);
		let reaches = 0;
		const keeper = (): MachineKeep => ({
			reach: async () => {
				reaches++;
				return host;
			},
			status: () => "ready",
		});
		const keep = new Box<MachineKeep>(keeper());
		const shown = new Box<Looked<Found>>({ kind: "reading" });
		let looks = 0;
		let report: (() => void) | undefined;
		const look = {
			watch: async (_host: MachineHost, _folder: string, _found: Found | undefined, poke: () => void) => {
				report = poke;
				return [];
			},
			look: async (): Promise<Found> => ({ kind: "found", n: ++looks }),
			inside: (found: Found) => found,
		};
		const run = withCancel(context);
		const following = followLocation(
			{
				machine: "m" as MachineId,
				kind: "k" as KindName,
				folder: "/work" as FolderPath,
				bound: ANYWHERE,
				keep,
				shown,
			},
			look,
			run.context,
		).catch(() => {});
		try {
			await eventually(
				() => looks,
				(n) => n === 1,
			);
			// Another machine's status changed: the keeper is new, this machine reached as before.
			keep.set(keeper());
			await eventually(
				() => reaches,
				(n) => n === 2,
			);
			assert.equal(looks, 1, "no look again");
			report!();
			await eventually(
				() => looks,
				(n) => n === 2,
			);
		} finally {
			run.cancel();
			await following;
		}
	});

	it("fails bound to a place a folder that is no placed one or outside its folders, with no look; looks through it anywhere", async () => {
		let resolved = 0;
		const host = hostResolving((path) => {
			resolved++;
			return path === "/work/link" ? "/elsewhere" : path;
		});
		const follow = async (folder: string, bound: LookBound) => {
			const keep = new Box<MachineKeep>({ reach: async () => host, status: () => "ready" });
			const shown = new Box<Looked<Found>>({ kind: "reading" });
			const look = counted();
			const run = withCancel(context);
			const at = { machine: "m" as MachineId, kind: "k" as KindName, folder: folder as FolderPath };
			const following = followLocation({ ...at, bound, keep, shown }, look, run.context).catch(() => {});
			try {
				await eventually(
					() => shown.value.kind,
					(kind) => kind !== "reading",
				);
				return { kind: shown.value.kind, looks: look.looks };
			} finally {
				run.cancel();
				await following;
			}
		};
		const place = placeOf(new Box<readonly FolderPath[]>(["/work" as FolderPath]));
		assert.deepEqual(await follow("/work/link", place), { kind: "failed", looks: 0 }, "no look through the link");
		assert.deepEqual(await follow("/other", place), { kind: "failed", looks: 0 }, "no look outside the folders");
		resolved = 0;
		assert.deepEqual(await follow("/work/link", ANYWHERE), { kind: "found", looks: 1 }, "anywhere: through it");
		assert.equal(resolved, 0, "and pay for no check");
	});

	it("bound to a place, shows only what it found inside the place's folders, filtered again when they change", async () => {
		const host = hostResolving((path) => path);
		const keep = new Box<MachineKeep>({ reach: async () => host, status: () => "ready" });
		const shown = new Box<Looked<Found>>({ kind: "reading" });
		const folders = new Box<readonly FolderPath[]>(["/work" as FolderPath, "/work/tree" as FolderPath]);
		const look = counted(["/work/AGENTS.md", "/AGENTS.md", "/home/.config/pi/AGENTS.md", "/work/tree/AGENTS.md"]);
		const run = withCancel(context);
		const at = { machine: "m" as MachineId, kind: "k" as KindName, folder: "/work/tree" as FolderPath };
		const following = followLocation({ ...at, bound: placeOf(folders), keep, shown }, look, run.context).catch(
			() => {},
		);
		const paths = () => (shown.value.kind === "found" ? shown.value.paths : undefined);
		try {
			await eventually(paths, (now) => now !== undefined);
			assert.deepEqual(paths(), ["/work/AGENTS.md", "/work/tree/AGENTS.md"], "nothing outside the folders");
			folders.set(["/work/tree" as FolderPath]);
			await eventually(paths, (now) => now?.length === 1);
			assert.deepEqual(paths(), ["/work/tree/AGENTS.md"], "a parent folder dropped with the folders");
		} finally {
			run.cancel();
			await following;
		}
	});
});
