// A restore's carry-over (`carry-over.ts`):
// - staging, on Pi Roam's real server (its Secrets seal): nothing staged when no carry-over has anything to carry; a
//   record per carry-over with one, sealed (its value never in the file);
// - applying: records apply in stage order whatever order they were contributed in, each leaving the file once applied
//   and the file going with the last; a record whose carry-over is not contributed waits, the ones after it with it,
//   and applies once it is; a throwing apply keeps its record and the ones after it for the next pass; a damaged file
//   is dropped, nothing applied; a record past one secret's size is sealed in chunks and comes back whole; a record
//   whose seal is damaged, or not of its carry-over's schema, is dropped and the ones after it apply; one whose key
//   isn't here stays for the next pass; the opened plaintext, joined, is cleared, and one not JSON or with an unexpected
//   key is reported without any of it; a failed rewrite of the file leaves no temporary file, the file as it was; a
//   file written before records were marked applied applies;
// - finishing, once every record applied: every finishing record's checkpoint written in one write, in reverse stage
//   order, before any cleanup runs, each cleanup leaving the file once it ran; a cleanup that threw runs again at the
//   next pass from its checkpoint; a file holding only checkpoints (a crash after they were written) runs them;
// - exporting: a record JSON can't carry (bytes, `undefined`) or not of its schema refuses the restore at the export,
//   nothing staged, even beside a valid one, reported by a fixed reason, never where in the record; so does a
//   carry-over with an empty name or no stage, before any export runs (a valid one before it too);
// - refreshing: a carry-over's refreshed record, read once the pull is done, is the one applied (`null` keeps the
//   exported one; one not of its schema refuses);
// - plugin tier, through the backup thing: a carry-over whose export throws refuses the restore, nothing marked
//   complete and no restart, and so does one whose refresh throws; one refreshing its record has the refreshed one
//   staged, read after the export; one whose export blocks is stopped by the restore's Cancel, which shows meanwhile.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type Mock, type TestContext } from "node:test";
import {
	bytes,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	int,
	obj,
	type PiRoamPrincipal,
	type TableItem,
	unknown,
	until,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import {
	FileSyncStateStore,
	FileSystemSyncRemote,
	NodeExecutionEnv,
	OneThing,
	ServerRuntime,
	stagedDir,
	uploadSession,
} from "@earendil-works/pi-roam/v1/server";
import { MAX_SECRET_VALUE_BYTES, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { builtInPlugin, pluginFacet, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { eventually } from "../../../test/until.ts";
import { applyCarryOver, carryOversByName, exportCarryOver, refreshCarryOver, stageCarryOver } from "../carry-over.ts";
import {
	CARRY_OVER_FILE,
	type CarryOverStage,
	type RestoreCarryOver,
	RestoreCarryOvers,
	restoreCarryOver,
} from "../contract.server.ts";
import type { CarryOverFile } from "../own.server.ts";
import { asOwner, type BackupWorld, folderChoice, newSession, oneOf, withBackup } from "./backup-world.ts";

/** What the carry-overs a case makes did, in order: `<name> <record>` per apply. */
type Log = string[];

/** A carry-over named `name` at `stage`, exporting `record` and logging each apply in `log` (`apply` may replace it). */
function carryOver(
	name: string,
	stage: CarryOverStage,
	record: unknown,
	log: Log,
	apply?: (record: unknown) => Promise<void>,
): RestoreCarryOver {
	return restoreCarryOver(unknown(), {
		name,
		stage,
		exported: async () => record,
		apply:
			apply ??
			(async (value) => {
				log.push(`${name} ${JSON.stringify(value)}`);
			}),
	});
}

/** The carry-overs as the registry composes them, by name. */
function registry(...carryOvers: RestoreCarryOver[]): ReadonlyMap<string, TableItem<RestoreCarryOver>> {
	return new Map(carryOvers.map((value) => [value.name, { value, plugin: "roam-test" }]));
}

/** `dir`'s carry-over file, as written. */
async function fileIn(dir: string): Promise<CarryOverFile> {
	return JSON.parse(await readFile(join(dir, CARRY_OVER_FILE), "utf8")) as CarryOverFile;
}

/** The names of the cleanups left in `dir`'s carry-over file, in its order; `undefined` without one. */
async function cleanupsLeft(dir: string): Promise<string[] | undefined> {
	if (!existsSync(join(dir, CARRY_OVER_FILE))) return undefined;
	return (await fileIn(dir)).cleanups?.map((cleanup) => cleanup.name);
}

/** The names of the records left in `dir`'s carry-over file, in its order; `undefined` without one. */
async function left(dir: string): Promise<string[] | undefined> {
	if (!existsSync(join(dir, CARRY_OVER_FILE))) return undefined;
	const file = JSON.parse(await readFile(join(dir, CARRY_OVER_FILE), "utf8")) as { records: { name: string }[] };
	return file.records.map((record) => record.name);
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
	async function inFolder(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>): Promise<void> {
		dir = await mkdtemp(join(tmpdir(), "pi-roam-carry-over-"));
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
		return restoreCarryOver(unknown(), {
			name,
			stage,
			exported: async () => ({ n: name }),
			apply: async (value) => {
				log.push(`${name} ${JSON.stringify(value)}`);
			},
			finish: {
				checkpoint: async (value) => {
					log.push(`checkpoint ${name} ${JSON.stringify(value)}`);
					return (value as { n: string }).n;
				},
				run: async (checkpoint) => {
					const file = existsSync(join(dir, CARRY_OVER_FILE)) ? await fileIn(dir) : undefined;
					const records = JSON.stringify(file?.records.map((each) => each.name));
					const cleanups = JSON.stringify(file?.cleanups?.map((each) => each.name));
					log.push(`run ${name} ${JSON.stringify(checkpoint)} records ${records} cleanups ${cleanups}`);
					await run?.();
				},
			},
		});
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
				watching("owner", "browser"),
			);
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			await applyCarryOver(dir, all, ctx);
			assert.deepEqual(log, [
				'owner {"n":"owner"}',
				'keys {"n":"keys"}',
				'signs {"n":"signs"}',
				'machines {"n":"machines"}',
			]);
			assert.deepEqual(
				seen,
				[
					["machines", "signs", "keys", "owner"],
					["keys", "signs", "machines"],
					["signs", "machines"],
					["machines"],
				],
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
			await applyCarryOver(dir, registry(keys, machines), ctx);
			assert.deepEqual(log, ["keys 1"], "machines waits behind the sign-ins");
			assert.deepEqual(await left(dir), ["signs", "machines"]);
			await applyCarryOver(dir, registry(keys, signs, machines), ctx);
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
			await assert.rejects(applyCarryOver(dir, all, ctx), /not yet/);
			assert.deepEqual(log, ["keys 1"]);
			assert.deepEqual(await left(dir), ["signs", "machines"]);
			fail = false;
			await applyCarryOver(dir, all, ctx);
			assert.deepEqual(log, ["keys 1", "signs 2", "machines 3"], "the applied record is not applied again");
			assert.equal(await left(dir), undefined);
		});
	});

	it("seals a record past one secret's size in chunks, and applies it whole", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			// Values each within a secret's size, together past it.
			const big = Array.from({ length: 3 }, (_, i) => String(i).repeat(MAX_SECRET_VALUE_BYTES - 100));
			const all = registry(carryOver("big", "sign-ins", big, log));
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			// ASCII: its JSON's length is its byte count.
			const chunks = Math.ceil(JSON.stringify(big).length / MAX_SECRET_VALUE_BYTES);
			assert.ok(chunks > 1);
			assert.equal((await fileIn(dir)).records[0]?.sealed.length, chunks, "a chunk per secret's size");
			await applyCarryOver(dir, all, ctx);
			assert.deepEqual(log, [`big ${JSON.stringify(big)}`]);
			assert.equal(await left(dir), undefined);
		});
	});

	it("drops a record whose seal is damaged, or not of its carry-over's schema, and applies the ones after it", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const counted = (name: string, stage: CarryOverStage, record: number) =>
				restoreCarryOver(int(), {
					name,
					stage,
					exported: async () => record,
					apply: async (value) => {
						log.push(`${name} ${value}`);
					},
				});
			const all = registry(
				counted("owner", "browser", 1),
				counted("keys", "vault", 2),
				counted("machines", "machines", 3),
			);
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			const file = await fileIn(dir);
			// The second record replaced by JSON not of its schema (the export refuses one), sealed with the same key.
			const secrets = await ctx.get(Secrets, {});
			const wrong = await secrets.seal({ value: new TextEncoder().encode('"not a number"') }, ctx);
			file.records[1] = { ...file.records[1]!, sealed: [wrong] };
			// A bit flipped in the first record's tag: it never opens.
			const sealed = file.records[0]!.sealed[0]!;
			const tag = Buffer.from(sealed.tag, "base64");
			tag[0]! ^= 1;
			const damaged = { ...sealed, tag: tag.toString("base64") };
			file.records[0] = { ...file.records[0]!, sealed: [damaged] };
			await writeFile(join(dir, CARRY_OVER_FILE), JSON.stringify(file));
			await applyCarryOver(dir, all, ctx);
			assert.deepEqual(log, ["machines 3"], "the damaged and the wrong one dropped, the next applied");
			assert.equal(await left(dir), undefined);
		});
	});

	it("keeps a record whose key isn't here for the next pass", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const all = registry(carryOver("keys", "vault", 1, log));
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			const file = await fileIn(dir);
			const sealed = file.records[0]!.sealed[0]!;
			// Sealed with a key no vault here has.
			file.records[0] = { ...file.records[0]!, sealed: [{ ...sealed, fingerprint: "0".repeat(64) }] };
			await writeFile(join(dir, CARRY_OVER_FILE), JSON.stringify(file));
			await assert.rejects(applyCarryOver(dir, all, ctx), /key/);
			assert.deepEqual(log, []);
			assert.deepEqual(await left(dir), ["keys"], "kept");
		});
	});

	it("clears the opened plaintext once joined, chunks and all", async (t) => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			// Past one secret's size: several chunks, joined into one buffer.
			const big = ["x".repeat(MAX_SECRET_VALUE_BYTES), "y".repeat(77)];
			const all = registry(carryOver("big", "sign-ins", big, log));
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			const length = JSON.stringify(big).length;
			const made: Buffer[] = [];
			const alloc = Buffer.alloc.bind(Buffer);
			t.mock.method(Buffer, "alloc", (size: number, ...rest: never[]) => {
				const buffer = alloc(size, ...rest);
				made.push(buffer);
				return buffer;
			});
			await applyCarryOver(dir, all, ctx);
			t.mock.restoreAll();
			assert.deepEqual(log, [`big ${JSON.stringify(big)}`]);
			const joined = made.filter((buffer) => buffer.byteLength === length);
			assert.equal(joined.length, 1, "the chunks joined in one buffer");
			assert.ok(
				joined[0]!.every((byte) => byte === 0),
				"the joined plaintext is cleared",
			);
		});
	});

	it("reports an opened record that is not JSON without any of its plaintext", async (t) => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const strict = restoreCarryOver(obj({ n: int() }), {
				name: "strict",
				stage: "sign-ins",
				exported: async () => ({ n: 2 }),
				apply: async (value) => {
					log.push(`strict ${JSON.stringify(value)}`);
				},
			});
			const all = registry(carryOver("keys", "vault", 1, log), strict, carryOver("machines", "machines", 3, log));
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			// The first record replaced by plaintext that is not JSON, the second by JSON with the marker as an unexpected
			// key, each sealed with the same key.
			const secrets = await ctx.get(Secrets, {});
			const marker = "CARRIED-PLAINTEXT-MARKER";
			const seal = (text: string) => secrets.seal({ value: new TextEncoder().encode(text) }, ctx);
			const file = await fileIn(dir);
			file.records[0] = { ...file.records[0]!, sealed: [await seal(`{"token": ${marker}`)] };
			file.records[1] = { ...file.records[1]!, sealed: [await seal(`{"n": 2, "${marker}": 1}`)] };
			await writeFile(join(dir, CARRY_OVER_FILE), JSON.stringify(file));
			const lines: string[] = [];
			t.mock.method(console, "error", (...args: unknown[]) => {
				lines.push(args.map(String).join(" "));
			});
			t.mock.method(console, "warn", (...args: unknown[]) => {
				lines.push(args.map(String).join(" "));
			});
			await applyCarryOver(dir, all, ctx);
			t.mock.restoreAll();
			assert.deepEqual(log, ["machines 3"], "the damaged and the wrong one dropped, the next applied");
			assert.ok(
				lines.some((line) => line.includes("keys is damaged")),
				"the damaged record is reported",
			);
			assert.ok(
				lines.some((line) => line.includes("strict is not its carry-over's")),
				"the wrong record is reported",
			);
			assert.equal(lines.join("\n").includes(marker), false, "no plaintext in the report");
		});
	});

	it("refuses at the export a record JSON can't carry, nothing staged, even beside a valid one", async () => {
		await inFolder(async (ctx) => {
			const valid = carryOver("keys", "vault", { n: 1 }, []);
			const raw = restoreCarryOver(bytes(), {
				name: "raw",
				stage: "sign-ins",
				exported: async () => new Uint8Array([1, 2, 3]),
				apply: async () => {},
			});
			const nothing = carryOver("nothing", "sign-ins", undefined, []);
			const inside = carryOver("inside", "sign-ins", { at: [1, new Uint8Array([1])] }, []);
			// A key the schema doesn't know, named in the check's reason: never in the error.
			const marker = "CARRIED-PLAINTEXT-MARKER";
			const unexpected = restoreCarryOver(obj({ n: int() }), {
				name: "unexpected",
				stage: "sign-ins",
				exported: async () => ({ n: 1, [marker]: 1 }),
				apply: async () => {},
			});
			for (const [wrong, why] of [
				[raw, /^Error: backup: carry-over raw exported a record that is not JSON \(an object that is not plain\)$/],
				[
					nothing,
					/^Error: backup: carry-over nothing exported a record that is not JSON \(a value of type undefined\)$/,
				],
				[
					inside,
					/^Error: backup: carry-over inside exported a record that is not JSON \(an object that is not plain\)$/,
				],
				[unexpected, /^Error: backup: carry-over unexpected exported a record not of its schema$/],
			] as const) {
				await assert.rejects(
					(async () => stageCarryOver(dir, await exportCarryOver(registry(valid, wrong), ctx)))(),
					why,
				);
				assert.deepEqual(await readdir(dir), [], "nothing staged");
			}
			// An `undefined` property is left out, as JSON does: still carried.
			const log: Log = [];
			const optional = carryOver("optional", "sign-ins", { a: 1, b: undefined }, log);
			await stageCarryOver(dir, await exportCarryOver(registry(valid, optional), ctx));
			await applyCarryOver(dir, registry(valid, optional), ctx);
			assert.deepEqual(log, ['optional {"a":1}']);
		});
	});

	it("refuses a carry-over with an empty name or no stage before any export runs, nothing staged", async () => {
		await inFolder(async (ctx) => {
			const exported: string[] = [];
			const named = (name: string, stage: CarryOverStage) =>
				restoreCarryOver(unknown(), {
					name,
					stage,
					exported: async () => {
						exported.push(name);
						return 1;
					},
					apply: async () => {},
				});
			// Each after a valid carry-over, which never exports either.
			for (const wrong of [named("", "vault"), named("nowhere", "nowhere" as CarryOverStage)]) {
				await assert.rejects(
					(async () => stageCarryOver(dir, await exportCarryOver(registry(named("keys", "vault"), wrong), ctx)))(),
					/^Error: backup: plugin roam-test contributed a carry-over with an invalid name or stage$/,
				);
				assert.deepEqual(await readdir(dir), [], "nothing staged");
			}
			assert.deepEqual(exported, [], "no export ran");
		});
	});

	it("composes a missing name for the preflight to refuse, and keeps the first of a name contributed twice", async () => {
		await inFolder(async (ctx) => {
			const named = (name: string | undefined, stage: CarryOverStage = "vault") =>
				restoreCarryOver(unknown(), {
					name: name as string,
					stage,
					exported: async () => name ?? "none",
					apply: async () => {},
				});
			const conflicts: { message: string; plugins: readonly string[] }[] = [];
			const report = (conflict: { message: string; plugins: readonly string[] }) => void conflicts.push(conflict);
			// A missing name: never keyed "undefined", reported, and the preflight refuses the restore.
			const missing = carryOversByName(
				[{ plugin: "p4-a", version: 1, value: [named("keys"), named(undefined)] }],
				report,
			);
			assert.equal(missing.has("undefined"), false);
			assert.deepEqual(conflicts, [
				{ message: "a carry-over with an invalid name or stage is contributed", plugins: ["p4-a"] },
			]);
			await assert.rejects(
				(async () => stageCarryOver(dir, await exportCarryOver(missing, ctx)))(),
				/^Error: backup: plugin p4-a contributed a carry-over with an invalid name or stage$/,
			);
			assert.deepEqual(await readdir(dir), [], "nothing staged");
			// A name twice in one contribution: the first kept, the second reported.
			conflicts.length = 0;
			const first = named("keys", "vault");
			const twice = carryOversByName(
				[{ plugin: "p4-a", version: 1, value: [first, named("keys", "machines")] }],
				report,
			);
			assert.deepEqual([...twice.keys()], ["keys"]);
			assert.equal(twice.get("keys")?.value, first);
			assert.deepEqual(conflicts, [
				{ message: 'carry-over "keys" is contributed twice in one contribution', plugins: ["p4-a"] },
			]);
		});
	});

	it("keeps the file as it was and no temporary file when a rewrite fails", async (t) => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const all = registry(carryOver("keys", "vault", 1, log), carryOver("machines", "machines", 3, log));
			await stageCarryOver(dir, await exportCarryOver(all, ctx));
			const before = await readFile(join(dir, CARRY_OVER_FILE), "utf8");
			// Every file handle's flush fails: the rewrite after the first record applied.
			const probe = await open(join(dir, "probe"), "w");
			await probe.close();
			await rm(join(dir, "probe"));
			t.mock.method(Object.getPrototypeOf(probe), "sync", async () => {
				throw new Error("carry-over test: no flush");
			});
			await assert.rejects(applyCarryOver(dir, all, ctx), /no flush/);
			t.mock.restoreAll();
			assert.deepEqual(await readdir(dir), [CARRY_OVER_FILE], "no temporary file");
			assert.equal(await readFile(join(dir, CARRY_OVER_FILE), "utf8"), before, "the file as it was");
		});
	});

	it("applies a refreshed record over the exported one; `null` keeps the exported; a wrong one refuses", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const refreshing = (name: string, refreshed: unknown) =>
				restoreCarryOver(obj({ n: int() }), {
					name,
					stage: "sign-ins",
					exported: async () => ({ n: 1 }),
					refreshed: async () => refreshed as { n: number } | null,
					apply: async (value) => {
						log.push(`${name} ${JSON.stringify(value)}`);
					},
				});
			const all = registry(
				refreshing("fresh", { n: 2 }),
				refreshing("kept", null),
				carryOver("plain", "machines", 3, log),
			);
			await stageCarryOver(dir, await refreshCarryOver(all, await exportCarryOver(all, ctx), ctx));
			await applyCarryOver(dir, all, ctx);
			assert.deepEqual(log, ['fresh {"n":2}', 'kept {"n":1}', "plain 3"]);
			const wrong = registry(refreshing("wrong", { n: "two" }));
			await assert.rejects(
				refreshCarryOver(wrong, await exportCarryOver(wrong, ctx), ctx),
				/^Error: backup: carry-over wrong exported a record not of its schema$/,
			);
		});
	});

	it("finishes once every record applied: every checkpoint written first, in reverse stage order, then each cleanup run", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			const keys = finishing("keys", "vault", log);
			const signs = carryOver("signs", "sign-ins", 2, log);
			const machines = finishing("machines", "machines", log);
			await stageCarryOver(dir, await exportCarryOver(registry(keys, signs, machines), ctx));
			await applyCarryOver(dir, registry(keys, machines), ctx);
			assert.deepEqual(log, ['keys {"n":"keys"}'], "nothing finishes while a record waits");
			assert.deepEqual(await left(dir), ["keys", "signs", "machines"], "the applied record stays, marked applied");
			await applyCarryOver(dir, registry(keys, signs, machines), ctx);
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
			await assert.rejects(applyCarryOver(dir, registry(keys), ctx), /not removed/);
			assert.deepEqual(await cleanupsLeft(dir), ["keys"], "the checkpoint stays");
			fail = false;
			await applyCarryOver(dir, registry(keys), ctx);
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
			await applyCarryOver(dir, registry(finishing("keys", "vault", log)), ctx);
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
			await applyCarryOver(dir, registry(keys), ctx);
			assert.deepEqual(log, ["keys 1"]);
			assert.equal(await left(dir), undefined);
		});
	});

	it("drops a damaged file, applying nothing", async () => {
		await inFolder(async (ctx) => {
			const log: Log = [];
			await writeFile(join(dir, CARRY_OVER_FILE), '{"version":1,"records":[{"name":"keys"}]}');
			await applyCarryOver(dir, registry(carryOver("keys", "vault", 1, log)), ctx);
			assert.deepEqual(log, []);
			assert.equal(existsSync(join(dir, CARRY_OVER_FILE)), false, "the damaged file is dropped");
		});
	});
});

/** The refreshing carry-over's name. */
const REFRESHING_NAME = "roam-test-carry-over-refreshing.refreshing";

/** What the refreshing carry-over did, in order, and whether its refresh throws. */
const refreshing = { calls: [] as string[], fail: false };

/** A plugin whose carry-over exports `"exported"` and refreshes it to `"refreshed"` (or throws, `refreshing.fail`). */
const REFRESHING = {
	name: "roam-test-carry-over-refreshing",
	facet: defineFacet((host) => {
		contribute(host, REFRESHING_NAME, (self) => {
			self.contribute(RestoreCarryOvers, [
				restoreCarryOver(unknown(), {
					name: REFRESHING_NAME,
					stage: "sign-ins",
					exported: async () => {
						refreshing.calls.push("exported");
						return "exported";
					},
					refreshed: async () => {
						refreshing.calls.push("refreshed");
						if (refreshing.fail) throw new Error("carry-over test: no refresh");
						return "refreshed";
					},
					apply: async () => {},
				}),
			]);
		});
	}),
};

/** A plugin whose carry-over's export throws. */
const THROWING = {
	name: "roam-test-carry-over",
	facet: defineFacet((host) => {
		contribute(host, "roam-test-carry-over.throwing", (self) => {
			self.contribute(RestoreCarryOvers, [
				restoreCarryOver(unknown(), {
					name: "roam-test-carry-over.throwing",
					stage: "sign-ins",
					exported: async () => {
						throw new Error("carry-over test: no export");
					},
					apply: async () => {},
				}),
			]);
		});
	}),
};

/** A plugin whose carry-over's export waits until its context is cancelled. */
const BLOCKING = {
	name: "roam-test-carry-over-blocking",
	facet: defineFacet((host) => {
		contribute(host, "roam-test-carry-over-blocking.blocking", (self) => {
			self.contribute(RestoreCarryOvers, [
				restoreCarryOver(unknown(), {
					name: "roam-test-carry-over-blocking.blocking",
					stage: "sign-ins",
					exported: async (ctx) => {
						await untilAborted(ctx);
						return null;
					},
					apply: async () => {},
				}),
			]);
		});
	}),
};

/** Puts a backup of device "a" in `world`'s folder (a server store of one commit), on a server a supervisor runs. */
async function backedUp(world: BackupWorld, t: TestContext): Promise<{ restart: Mock<() => void> }> {
	const opened = await storeWithWriter();
	const state = await mkdtemp(join(tmpdir(), "pi-roam-carry-over-state-"));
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
	// A server a supervisor runs (`pi-roam start`): the only one a restore goes on for.
	const supervised = runtime as { supervised: boolean };
	const was = supervised.supervised;
	supervised.supervised = true;
	t.after(() => {
		supervised.supervised = was;
	});
	return { restart: t.mock.method(runtime, "restart", () => {}) };
}

describe("a restore whose carry-over can't export", () => {
	it("is refused, nothing marked complete and no restart", async (t) => {
		await withBackup(
			async (world) => {
				const { restart } = await backedUp(world, t);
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

describe("a restore whose carry-over refreshes its record", () => {
	it("is refused when the refresh throws, nothing marked complete and no restart", async (t) => {
		await withBackup(
			async (world) => {
				const { restart } = await backedUp(world, t);
				// The secrets plugin's record needs its vault, which Pi makes just after it starts.
				await oneOf(world.t, FileVaultKind.name);
				refreshing.fail = true;
				t.after(() => {
					refreshing.fail = false;
				});
				await assert.rejects(
					asOwner(world, (backup, ctx) => backup.restore({ target: folderChoice(world), device: "a" }, ctx)),
					/no refresh/,
				);
				const staged = stagedDir(world.dataDir);
				assert.equal(existsSync(join(staged, ".complete")), false, "nothing is marked complete");
				assert.equal(existsSync(join(staged, CARRY_OVER_FILE)), false, "no carry-over file");
				assert.equal(restart.mock.callCount(), 0, "no restart");
			},
			[REFRESHING, await pluginFacet(builtInPlugin("secrets"), "server", context)],
		);
	});

	it("stages the refreshed record, read after the export", async (t) => {
		await withBackup(
			async (world) => {
				await backedUp(world, t);
				await oneOf(world.t, FileVaultKind.name);
				refreshing.calls.length = 0;
				await asOwner(world, (backup, ctx) => backup.restore({ target: folderChoice(world), device: "a" }, ctx));
				assert.deepEqual(refreshing.calls, ["exported", "refreshed"]);
				const log: Log = [];
				const staged = stagedDir(world.dataDir);
				// The secrets plugin's record (its vault custody) first, applied here as nothing.
				const vault = carryOver("pi.secrets.vault", "vault", null, log, async () => {});
				const mine = carryOver(REFRESHING_NAME, "sign-ins", null, log);
				await world.t.host.root((ctx) => applyCarryOver(staged, registry(vault, mine), ctx), context);
				assert.deepEqual(log, [`${REFRESHING_NAME} "refreshed"`], "the refreshed record applies");
			},
			[REFRESHING, await pluginFacet(builtInPlugin("secrets"), "server", context)],
		);
	});
});

describe("a restore whose carry-over's export blocks", () => {
	it("shows its Cancel meanwhile, and its Cancel stops the export and lets the Pi take changes again", async (t) => {
		await withBackup(
			async (world) => {
				const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
				// A server a supervisor runs (`pi-roam start`): the only one a restore goes on for.
				const supervised = runtime as { supervised: boolean };
				const was = supervised.supervised;
				supervised.supervised = true;
				t.after(() => {
					supervised.supervised = was;
				});
				const restart = t.mock.method(runtime, "restart", () => {});
				const restoring = asOwner(world, (backup, ctx) =>
					backup.restore({ target: folderChoice(world), device: "a" }, ctx),
				);
				restoring.catch(() => {});
				// Told before the export: the page shows the restore under way, with its Cancel.
				const restoringNow = () =>
					asOwner(world, async (backup, ctx) => {
						const watch = await backup.restoring.watch(ctx);
						try {
							return watch.value;
						} finally {
							await watch.stop();
						}
					});
				await eventually(restoringNow, (now) => now.kind === "pulling");
				await asOwner(world, (backup, ctx) => backup.cancelRestore({}, ctx));
				await assert.rejects(restoring, /the restore was stopped/);
				assert.equal(existsSync(join(stagedDir(world.dataDir), CARRY_OVER_FILE)), false, "no carry-over file");
				assert.equal(restart.mock.callCount(), 0, "no restart");
				await newSession(world, "after");
			},
			[BLOCKING],
		);
	});
});
