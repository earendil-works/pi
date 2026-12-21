// A store's uploads following its backup (`store-uploads.ts`): an uploader for the chosen target once the store is
// backed up, with that target's bookmarks, kept when the target is only followed again, made anew for another target
// and the old one stopped; `paused` (`no_target`) while none is chosen and (`off`) when backup is turned off after
// uploads ran, nothing reported for a store never backed up; each commit fed to the uploader; a stopped uploader pauses
// the store (the cap counts), a new one resumes it; what is left goes once more when it ends; one change followed at a
// time (a pause still being written lands before the resume after it). A fake uploader records what it is asked; the
// store is a real one.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	method,
	nul,
	plugin,
	union,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { SyncFileSystem } from "@earendil-works/pi-roam/v1/worker";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { eventually } from "../../../test/until.ts";
import { type BackupStatus, BackupTargetId } from "../contract.ts";
import { stoppedMessage } from "../messages.ts";
import { StoreUploads } from "../store-uploads.ts";
import type { BackupUploader } from "../uploader.ts";

const backupTestPlugin = plugin("backup-test");

/** Two targets' ids: the backup's own brand, made here for the test. */
const T1 = "t1" as BackupTargetId;
const T2 = "t2" as BackupTargetId;

/** What the test switches: whether the store is backed up, and the chosen target. */
const Switch = backupTestPlugin.local("switch", {
	version: 1,
	params: {},
	members: {
		on: bool(),
		target: union([BackupTargetId, nul()]),
		/** A change of neither (a target's settings edited, its id kept). */
		nudges: int(),
		set: method(bool()),
		setTarget: method(union([BackupTargetId, nul()])),
		nudge: method(),
	},
});

const switchFacet = defineFacet((host) =>
	host.serve(Switch, (_params, self) => {
		const on = self.writable(false);
		const target = self.writable<BackupTargetId | null>(null);
		const nudges = self.writable(0);
		return {
			on: self.derive([on], ([value]) => value),
			target: self.derive([target], ([value]) => value),
			nudges: self.derive([nudges], ([value]) => value),
			nudge: async () => {
				nudges.set(nudges.value + 1);
				return null;
			},
			set: async (value) => {
				on.set(value);
				return null;
			},
			setTarget: async (value) => {
				target.set(value);
				return null;
			},
		};
	}),
);

/** A fake uploader: what it was asked, and the report it was given. */
type Fake = {
	readonly bookmarks: string;
	readonly report: (status: BackupStatus) => void;
	committed: number;
	stopped: boolean;
	closed: boolean;
	/** What its close does before it resolves (a final flush's report). */
	closing?: () => void;
};

/** Runs `test` with a store, its uploads running, the switch, the uploaders made and the statuses reported. */
async function withUploads(
	test: (world: {
		readonly add: (n: number) => Promise<number>;
		readonly dir: string;
		readonly sw: {
			set(on: boolean): Promise<unknown>;
			setTarget(target: BackupTargetId | null): Promise<unknown>;
			nudge(): Promise<unknown>;
		};
		readonly made: Fake[];
		readonly reports: { readonly status: BackupStatus; readonly target: string | undefined }[];
		readonly end: () => Promise<void>;
	}) => Promise<void>,
	wrap: (files: SyncFileSystem) => SyncFileSystem = (files) => files,
): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-backup-store-uploads-"));
	const opened = await storeWithWriter([{ name: "backup-test-switch", facet: switchFacet }]);
	const sw = await opened.host.get(Switch, {}, context);
	const made: Fake[] = [];
	const reports: { status: BackupStatus; target: BackupTargetId | undefined }[] = [];
	const uploads = new StoreUploads({
		store: opened.store,
		dir,
		files: wrap(new NodeExecutionEnv({ cwd: dir })),
		on: () => sw.on.value,
		target: () => sw.target.value ?? undefined,
		uploader: (bookmarks, report) => {
			const fake: Fake = { bookmarks, report, committed: 0, stopped: false, closed: false };
			made.push(fake);
			// The members `StoreUploads` uses; a cast: the fake is no `BackupUploader` by its private fields.
			return {
				committed: () => void fake.committed++,
				stop: async () => {
					fake.stopped = true;
				},
				close: async () => {
					fake.closing?.();
					fake.closed = true;
				},
			} as unknown as BackupUploader;
		},
		report: (status, target) => reports.push({ status, target }),
	});
	const { context: running, cancel } = withCancel(context);
	const run = uploads.run([sw.on, sw.target, sw.nudges], running);
	try {
		await test({
			add: opened.add,
			dir,
			sw: {
				set: (on) => sw.set(on, context),
				setTarget: (target) => sw.setTarget(target, context),
				nudge: () => sw.nudge(context),
			},
			made,
			reports,
			end: async () => {
				cancel(new Error("ended"));
				await run;
			},
		});
	} finally {
		cancel(new Error("ended"));
		await run;
		await opened.close();
		await rm(dir, { recursive: true, force: true });
	}
}

/** Whether `reports` holds a paused state for `reason`, reported with no target. */
function paused(reports: readonly { status: BackupStatus; target: string | undefined }[], reason: string): boolean {
	return reports.some(
		({ status, target }) => status.state.kind === "paused" && status.state.reason === reason && target === undefined,
	);
}

describe("a store's uploads", () => {
	it("make an uploader for the chosen target once backed up, and anew for another, the old one stopped", async () => {
		await withUploads(async ({ dir, sw, made, reports }) => {
			await sw.set(true);
			await eventually(
				() => paused(reports, "no_target"),
				(found) => found,
			);
			assert.equal(made.length, 0);
			await sw.setTarget(T1);
			await eventually(
				() => made.length,
				(n) => n === 1,
			);
			assert.equal(made[0]!.bookmarks, join(dir, "backup", "t1"));
			// The same target, followed again (its settings edited): the same uploader; the next one made is t2's.
			await sw.nudge();
			await sw.setTarget(T2);
			await eventually(
				() => made.length,
				(n) => n === 2,
			);
			assert.equal(made[0]!.stopped, true);
			assert.equal(made[1]!.bookmarks, join(dir, "backup", "t2"));
			// The uploader's statuses go out with its target.
			made[1]!.report({ state: { kind: "synced" }, reportedAt: ids.epochMs(1) });
			assert.deepEqual(reports.at(-1), {
				status: { state: { kind: "synced" }, reportedAt: ids.epochMs(1) },
				target: T2,
			});
		});
	});

	it("pause with off when backup is turned off after uploads ran; report none for one never backed up", async () => {
		await withUploads(async ({ sw, made, reports }) => {
			await sw.setTarget(T1);
			await sw.set(false);
			assert.deepEqual(reports, []);
			await sw.set(true);
			await eventually(
				() => made.length,
				(n) => n === 1,
			);
			await sw.set(false);
			await eventually(
				() => paused(reports, "off"),
				(found) => found,
			);
			assert.equal(made[0]!.stopped, true);
		});
	});

	it("pause with off when backup is turned off after a pause for no target, though no uploader ran", async () => {
		await withUploads(async ({ sw, made, reports }) => {
			// Page audit round 2: on, with no place chosen ("no place chosen"); off; a place chosen while off. The last word
			// stayed "no place chosen" though a place was chosen: off was said only by a store whose uploader had run.
			await sw.set(true);
			await eventually(
				() => paused(reports, "no_target"),
				(found) => found,
			);
			await sw.set(false);
			await sw.setTarget(T1);
			await eventually(
				() => reports.at(-1)?.status.state,
				(state) => state?.kind === "paused" && state.reason === "off",
			);
			assert.equal(made.length, 0, "no uploader ran");
		});
	});

	it("feed each commit to the uploader, and send what is left once more when they end", async () => {
		await withUploads(async ({ add, sw, made, end }) => {
			await sw.setTarget(T1);
			await sw.set(true);
			await eventually(
				() => made.length,
				(n) => n === 1,
			);
			await add(1);
			await add(2);
			assert.equal(made[0]!.committed, 2);
			await end();
			assert.equal(made[0]!.closed, true);
		});
	});

	it("pause the store when an uploader stops, and resume it with a new one", async () => {
		await withUploads(async ({ dir, sw, made }) => {
			const pausedFile = join(dir, "backup", "paused.json");
			await sw.setTarget(T1);
			await sw.set(true);
			await eventually(
				() => made.length,
				(n) => n === 1,
			);
			made[0]!.report({
				state: {
					kind: "stopped",
					reason: "refused",
					problem: { message: stoppedMessage("refused"), details: "no" },
				},
				reportedAt: ids.epochMs(1),
			});
			await eventually(
				() => existsSync(pausedFile),
				(written) => written,
			);
			await sw.setTarget(T2);
			await eventually(
				() => existsSync(pausedFile),
				(written) => !written,
			);
		});
	});

	it("follow one change at a time: a pause still being written lands before the resume after it", async () => {
		const gate = Promise.withResolvers<void>();
		const written = Promise.withResolvers<void>();
		// The pause file's write held until the next change was followed (a slow disk).
		const slow = (files: SyncFileSystem): SyncFileSystem =>
			new Proxy(files, {
				get: (target, key) =>
					key === "writeFile"
						? async (...args: Parameters<SyncFileSystem["writeFile"]>) => {
								await gate.promise;
								const done = await target.writeFile(...args);
								written.resolve();
								return done;
							}
						: Reflect.get(target, key),
			});
		await withUploads(async ({ dir, sw, made }) => {
			// Off with a target: paused (its file written, held); then on: resumed, the uploader made.
			await sw.setTarget(T1);
			await sw.set(true);
			gate.resolve();
			await written.promise;
			await eventually(
				() => made.length,
				(n) => n === 1,
			);
			assert.equal(existsSync(join(dir, "backup", "paused.json")), false);
		}, slow);
	});

	it("join a pause the final flush queues as it stops: none is written after they end", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, recheck): the pause queue was joined before the uploader's close,
		// whose final flush can stop (an invalid target) and queue a pause: `run` returned before its write.
		const written = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		let saved = false;
		let armed = false;
		// The pause file's write, once armed, held until the test lets it go (a slow disk); every other as it is.
		const slow = (files: SyncFileSystem): SyncFileSystem =>
			new Proxy(files, {
				get: (target, key) =>
					key === "writeFile"
						? async (...args: Parameters<SyncFileSystem["writeFile"]>) => {
								if (!armed || !String(args[0]).endsWith("paused.json")) return target.writeFile(...args);
								written.resolve();
								await gate.promise;
								const done = await target.writeFile(...args);
								saved = true;
								return done;
							}
						: bound(target, key),
			});
		await withUploads(async ({ sw, made, end }) => {
			await sw.setTarget(T1);
			await sw.set(true);
			await eventually(
				() => made.length,
				(n) => n === 1,
			);
			// Its close (the final flush) reports stopped: the store is paused as it ends.
			made[0]!.closing = () =>
				made[0]!.report({
					state: {
						kind: "stopped",
						reason: "invalid_target",
						problem: { message: stoppedMessage("invalid_target"), details: "x" },
					},
					reportedAt: ids.epochMs(1),
				});
			armed = true;
			// Whether the pause was written when `run` returned.
			const savedAtEnd = end().then(() => saved);
			await written.promise;
			gate.resolve();
			assert.equal(await savedAtEnd, true, "ended before the pause it queued was written");
		}, slow);
	});
});

/** `target`'s member `key`, a method bound to `target` (a proxy forwarding it keeps the class's private fields). */
function bound(target: object, key: string | symbol): unknown {
	const value: unknown = Reflect.get(target, key, target);
	return typeof value === "function" ? value.bind(target) : value;
}
