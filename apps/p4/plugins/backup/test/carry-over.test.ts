// A restore's carry-over (`carry-over.ts`):
// - staging, on p4's real server (its Secrets seal): nothing staged when no carry-over has anything to carry; a record
//   per carry-over with one, sealed (its value never in the file);
// - applying: records apply in stage order whatever order they were contributed in, each leaving the file once applied
//   and the file going with the last; a record whose carry-over is not contributed waits, the ones after it with it,
//   and applies once it is; a throwing apply keeps its record and the ones after it for the next pass; a damaged file
//   is dropped, nothing applied; a file written before records were marked applied applies; an apply that throws
//   after its carry-over was replaced (its plugin reloaded) ends the pass quietly, its record kept for the new code;
// - finishing, once every record applied: every finishing record's checkpoint written in one write, in reverse stage
//   order, before any cleanup runs, each cleanup leaving the file once it ran; a cleanup that threw runs again at the
//   next pass from its checkpoint; a file holding only checkpoints (a crash after they were written) runs them;
// - plugin tier, through the backup thing: a carry-over whose export throws refuses the restore, nothing marked
//   complete and no restart.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type JsonValue,
	type P4Principal,
	type TableItem,
	until,
} from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import {
	FileSyncStateStore,
	FileSystemSyncRemote,
	NodeExecutionEnv,
	OneThing,
	ServerRuntime,
	stagedDir,
	uploadSession,
} from "@earendil-works/p4/v1/server";
import { type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import {
	applyCarryOver,
	CARRY_OVER_FILE,
	type CarryOverRegistry,
	exportCarryOver,
	stageCarryOver,
} from "../carry-over.ts";
import { type CarryOverStage, type RestoreCarryOver, RestoreCarryOvers } from "../contract.server.ts";
import { asOwner, folderChoice, withBackup } from "./backup-world.ts";

/** What the carry-overs a case makes did, in order: `<name> <record>` per apply. */
type Log = string[];

/** A carry-over named `name` at `stage`, exporting `record` and logging each apply in `log` (`apply` may replace it). */
function carryOver(
	name: string,
	stage: CarryOverStage,
	record: JsonValue | null,
	log: Log,
	apply?: (record: JsonValue) => Promise<void>,
): RestoreCarryOver {
	return {
		name,
		stage,
		exported: async () => record,
		apply:
			apply ??
			(async (value) => {
				log.push(`${name} ${JSON.stringify(value)}`);
			}),
	};
}

/** The carry-overs as the registry composes them, by name. */
function registry(...carryOvers: RestoreCarryOver[]): ReadonlyMap<string, TableItem<RestoreCarryOver>> {
	return new Map(carryOvers.map((value) => [value.name, { value, plugin: "p4-test" }]));
}

/** The carry-overs as the registry holds them, for a pass. */
function live(...carryOvers: RestoreCarryOver[]): CarryOverRegistry {
	return { value: registry(...carryOvers) };
}

/** `dir`'s carry-over file as written; `undefined` without one. */
async function carried(
	dir: string,
): Promise<{ records: { name: string }[]; cleanups?: { name: string }[] } | undefined> {
	if (!existsSync(join(dir, CARRY_OVER_FILE))) return undefined;
	return JSON.parse(await readFile(join(dir, CARRY_OVER_FILE), "utf8"));
}

/** The names of the records left in `dir`'s carry-over file, in its order; `undefined` without one. */
async function left(dir: string): Promise<string[] | undefined> {
	return (await carried(dir))?.records.map((record) => record.name);
}

/** The names of the cleanups left in `dir`'s carry-over file, in its order; `undefined` without one. */
async function cleanupsLeft(dir: string): Promise<string[] | undefined> {
	return (await carried(dir))?.cleanups?.map((cleanup) => cleanup.name);
}

describe("a restore's carry-over", () => {
	let server: TestServer;
	let dir: string;
	before(async () => {
		server = await testServer({}, context);
		// Sealing needs Pi's vault, made as the server starts.
		const vault = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await until(vault.thing, (thing) => thing !== "", within("the server's vault", context));
	});
	after(async () => {
		await server.close(context);
	});

	/** Runs `fn` as the server, in a fresh folder standing for both the staging folder and the data directory. */
	async function inFolder(fn: (ctx: Ctx<P4Principal>) => Promise<void>): Promise<void> {
		dir = await mkdtemp(join(tmpdir(), "p4-carry-over-"));
		try {
			await server.host.root(fn, context);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	/**
	 * A carry-over named `name` at `stage` that finishes: its checkpoint the record's `n`, each step logged in `log` (a
	 * run with what the file holds then), `run` called first in each run.
	 */
	function finishing(name: string, stage: CarryOverStage, log: Log, run?: () => Promise<void>): RestoreCarryOver {
		return {
			...carryOver(name, stage, { n: name }, log),
			finish: {
				checkpoint: async (value) => {
					log.push(`checkpoint ${name} ${JSON.stringify(value)}`);
					return (value as { n: string }).n;
				},
				run: async (checkpoint) => {
					const file = await carried(dir);
					log.push(
						`run ${name} ${JSON.stringify(checkpoint)} records ${JSON.stringify(file?.records.map((each) => each.name))} cleanups ${JSON.stringify(file?.cleanups?.map((each) => each.name))}`,
					);
					await run?.();
				},
			},
		};
	}

	it("stages nothing when no carry-over has anything to carry", async () => {
		await inFolder(async (ctx) => {
			await stageCarryOver(dir, await exportCarryOver(registry(carryOver("a", "vault", null, [])), ctx));
			assert.deepEqual(await readdir(dir), [], "no file");
		});
	});

	it("seals each record: its value never in the file", async () => {
		await inFolder(async (ctx) => {
			await stageCarryOver(
				dir,
				await exportCarryOver(registry(carryOver("a", "sign-ins", { token: "plain-token-value" }, [])), ctx),
			);
			const text = await readFile(join(dir, CARRY_OVER_FILE), "utf8");
			assert.equal(text.includes("plain-token-value"), false, "the record's value is sealed");
			assert.deepEqual(await left(dir), ["a"]);
		});
	});

	it("applies records in stage order, each leaving the file, the file going with the last", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const seen: (string[] | undefined)[] = [];
			const watching = (name: string, stage: CarryOverStage) =>
				carryOver(name, stage, { n: name }, log, async (value) => {
					log.push(`${name} ${JSON.stringify(value)}`);
					seen.push(await left(dir));
				});
			const all = registry(
				watching("machines", "machines"),
				watching("signs", "sign-ins"),
				watching("keys", "vault"),
			);
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			await applyCarryOver(dir, { value: all }, ctx);
			assert.deepEqual(log, ['keys {"n":"keys"}', 'signs {"n":"signs"}', 'machines {"n":"machines"}']);
			assert.deepEqual(
				seen,
				[["machines", "signs", "keys"], ["signs", "machines"], ["machines"]],
				"each applied record left the file before the next applied",
			);
			assert.equal(await left(dir), undefined, "the file went with the last");
		});
	});

	it("waits for a carry-over not contributed yet, the records after it too, and applies them once it is", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const keys = carryOver("keys", "vault", 1, log);
			const signs = carryOver("signs", "sign-ins", 2, log);
			const machines = carryOver("machines", "machines", 3, log);
			await stageCarryOver(dir, await exportCarryOver(registry(keys, signs, machines), ctx));
			await applyCarryOver(dir, live(keys, machines), ctx);
			assert.deepEqual(log, ["keys 1"], "machines waits behind the sign-ins");
			assert.deepEqual(await left(dir), ["signs", "machines"]);
			await applyCarryOver(dir, live(keys, signs, machines), ctx);
			assert.deepEqual(log, ["keys 1", "signs 2", "machines 3"]);
			assert.equal(await left(dir), undefined);
		});
	});

	it("keeps a record whose apply throws, and the ones after it, for the next pass", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			let fail = true;
			const signs = carryOver("signs", "sign-ins", 2, log, async (value) => {
				if (fail) throw new Error("not yet");
				log.push(`signs ${JSON.stringify(value)}`);
			});
			const all = registry(carryOver("keys", "vault", 1, log), signs, carryOver("machines", "machines", 3, log));
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			await assert.rejects(applyCarryOver(dir, { value: all }, ctx), /not yet/);
			assert.deepEqual(log, ["keys 1"]);
			assert.deepEqual(await left(dir), ["signs", "machines"]);
			fail = false;
			await applyCarryOver(dir, { value: all }, ctx);
			assert.deepEqual(log, ["keys 1", "signs 2", "machines 3"], "the applied record is not applied again");
			assert.equal(await left(dir), undefined);
		});
	});

	it("ends a pass quietly, keeping the record, when its carry-over was replaced while it applied (a reload)", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const carryOvers: { value: ReadonlyMap<string, TableItem<RestoreCarryOver>> } = { value: registry() };
			const replaced = carryOver("keys", "vault", 1, log, async () => {
				carryOvers.value = registry(carryOver("keys", "vault", 1, log));
				throw new Error("released");
			});
			await stageCarryOver(dir, await exportCarryOver(registry(replaced), ctx));
			carryOvers.value = registry(replaced);
			await applyCarryOver(dir, carryOvers, ctx);
			assert.deepEqual(await left(dir), ["keys"], "kept for the pass the new code runs");
			await applyCarryOver(dir, carryOvers, ctx);
			assert.deepEqual(log, ["keys 1"]);
			assert.equal(await left(dir), undefined);
		});
	});

	it("finishes once every record applied: every checkpoint written first, in reverse stage order, then each cleanup run", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const keys = finishing("keys", "vault", log);
			const signs = carryOver("signs", "sign-ins", 2, log);
			const machines = finishing("machines", "machines", log);
			await stageCarryOver(dir, await exportCarryOver(registry(keys, signs, machines), ctx));
			await applyCarryOver(dir, live(keys, machines), ctx);
			assert.deepEqual(log, ['keys {"n":"keys"}'], "nothing finishes while a record waits");
			assert.deepEqual(await left(dir), ["keys", "signs", "machines"], "the applied record stays, marked applied");
			await applyCarryOver(dir, live(keys, signs, machines), ctx);
			assert.deepEqual(log, [
				'keys {"n":"keys"}',
				"signs 2",
				'machines {"n":"machines"}',
				'checkpoint machines {"n":"machines"}',
				'checkpoint keys {"n":"keys"}',
				'run machines "machines" records [] cleanups ["machines","keys"]',
				'run keys "keys" records [] cleanups ["keys"]',
			]);
			assert.equal(await left(dir), undefined, "the file went with the last cleanup");
		});
	});

	it("runs a cleanup whose run threw again at the next pass, from its checkpoint, the record not opened again", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			let fail = true;
			const keys = finishing("keys", "vault", log, async () => {
				if (fail) throw new Error("not removed");
			});
			await stageCarryOver(dir, await exportCarryOver(registry(keys), ctx));
			await assert.rejects(applyCarryOver(dir, live(keys), ctx), /not removed/);
			assert.deepEqual(await cleanupsLeft(dir), ["keys"], "the checkpoint stays");
			fail = false;
			await applyCarryOver(dir, live(keys), ctx);
			assert.deepEqual(log, [
				'keys {"n":"keys"}',
				'checkpoint keys {"n":"keys"}',
				'run keys "keys" records [] cleanups ["keys"]',
				'run keys "keys" records [] cleanups ["keys"]',
			]);
			assert.equal(await left(dir), undefined);
		});
	});

	it("runs the cleanups of a file holding only checkpoints, as a crash after they were written leaves it", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const file = { version: 1, records: [], cleanups: [{ name: "keys", checkpoint: "keys" }] };
			await writeFile(join(dir, CARRY_OVER_FILE), JSON.stringify(file));
			await applyCarryOver(dir, live(finishing("keys", "vault", log)), ctx);
			assert.deepEqual(log, ['run keys "keys" records [] cleanups ["keys"]']);
			assert.equal(await left(dir), undefined);
		});
	});

	it("applies the records of a file written before records were marked applied, read as not applied", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const keys = carryOver("keys", "vault", 1, log);
			await stageCarryOver(dir, await exportCarryOver(registry(keys), ctx));
			const path = join(dir, CARRY_OVER_FILE);
			const file = JSON.parse(await readFile(path, "utf8")) as { records: { applied?: boolean }[] };
			for (const record of file.records) delete record.applied;
			await writeFile(path, JSON.stringify(file));
			await applyCarryOver(dir, live(keys), ctx);
			assert.deepEqual(log, ["keys 1"]);
			assert.equal(await left(dir), undefined);
		});
	});

	it("drops a damaged file, applying nothing", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			await writeFile(join(dir, CARRY_OVER_FILE), '{"version":1,"records":[{"name":"keys"}]}');
			await applyCarryOver(dir, live(carryOver("keys", "vault", 1, log)), ctx);
			assert.deepEqual(log, []);
			assert.equal(existsSync(join(dir, CARRY_OVER_FILE)), false, "the damaged file is dropped");
		});
	});
});

/** A plugin whose carry-over's export throws. */
const THROWING = {
	name: "p4-test-carry-over",
	facet: defineFacet((host) => {
		contribute(host, "p4-test-carry-over.throwing", (self) => {
			self.contribute(RestoreCarryOvers, [
				{
					name: "p4-test-carry-over.throwing",
					stage: "sign-ins",
					exported: async () => {
						throw new Error("carry-over test: no export");
					},
					apply: async () => {},
				},
			]);
		});
	}),
};

describe("a restore whose carry-over can't export", () => {
	it("is refused, nothing marked complete and no restart", async (t) => {
		await withBackup(
			async (world) => {
				// A backup of device "a" in the world's folder: a server store of one commit.
				const opened = await storeWithWriter();
				const state = await mkdtemp(join(tmpdir(), "p4-carry-over-state-"));
				try {
					await opened.add(1);
					const files = new NodeExecutionEnv({ cwd: world.folder });
					await uploadSession({
						sessionId: "server-a",
						device: "a",
						source: opened.store,
						store: new FileSystemSyncRemote(files, world.folder),
						state: new FileSyncStateStore(files, state),
						context,
					});
				} finally {
					await opened.close();
					await rm(state, { recursive: true, force: true });
				}
				const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
				// A server a supervisor runs (`p4 start`): the only one a restore goes on for.
				const supervised = runtime as { supervised: boolean };
				const was = supervised.supervised;
				supervised.supervised = true;
				t.after(() => {
					supervised.supervised = was;
				});
				const restart = t.mock.method(runtime, "restart", () => {});
				await assert.rejects(
					asOwner(world, (backup, ctx) => backup.restore({ target: folderChoice(world), device: "a" }, ctx)),
					/no export/,
				);
				const staged = stagedDir(world.dataDir);
				assert.equal(existsSync(join(staged, ".complete")), false, "nothing is marked complete");
				assert.equal(existsSync(join(staged, CARRY_OVER_FILE)), false, "no carry-over file");
				// The restart is set only once a restore went through.
				assert.equal(restart.mock.callCount(), 0, "no restart");
				// The refused restore left no restore under way: the next one runs, its export first again (not "restoring").
				await assert.rejects(
					asOwner(world, (backup, ctx) => backup.restore({ target: folderChoice(world), device: "a" }, ctx)),
					/no export/,
				);
			},
			[THROWING],
		);
	});
});
