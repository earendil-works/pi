// The Pi's backup from the config files (`backup-policy.ts`, the backup kind's `policy.value`; plugin tier, beside the
// sessions and environments plugins): read as stored (the target without its id); a folder target's machine named by
// key resolves (a malformed reference leaves the target out, nothing beside it), a Radius target without its
// organization is left out, `enabled: true` waits for a target the files set that isn't valid (left out or waiting)
// and goes once one is pushed; `apply` writes off, then the target, then on, an unreachable target failing and taking
// `enabled: true` with it; and through the Pi's own pi.json, a lock on `enabled` refuses the owner's change of it.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isChordError } from "@earendil-works/pi-roam/v1";
import { lockedOn, valueHooksOf } from "../../../test/things/kind-server.ts";
import { BackupKind } from "../contract.ts";
import { type BackupWorld, folderChoice, oneOf, setEnabled, withBackup } from "./backup-world.ts";

/** A field given as the files give it (`recorded`: pushed already). */
const given = (value: unknown, recorded = false) => ({ kind: "given" as const, value: value as never, recorded });

/** The backup kind's value hooks on `world`'s host, and its thing. */
async function hooksOf(world: BackupWorld) {
	return { hooks: await valueHooksOf(world.t.host, BackupKind.name), thing: await oneOf(world.t, BackupKind.name) };
}

describe("the Pi's backup from the files", () => {
	it("reads as stored, and writes off, the target, then on", async () => {
		await withBackup(async (world) => {
			const { hooks, thing } = await hooksOf(world);
			assert.deepEqual(await hooks.read(thing), { enabled: false, target: null });
			const target = folderChoice(world);
			assert.deepEqual(await hooks.apply(thing, { enabled: true, target }), {
				target: { kind: "written" },
				enabled: { kind: "written" },
			});
			assert.deepEqual(await hooks.read(thing), { enabled: true, target });
		});
	});

	it("resolves a folder's machine by key, leaves out a Radius target without its organization", async () => {
		await withBackup(async (world) => {
			const { hooks, thing } = await hooksOf(world);
			const byKey = {
				type: "folder",
				settings: { machine: { thing: "pi.environments.this-device" }, path: world.folder },
			};
			assert.deepEqual(await hooks.convert(thing, { target: given(byKey) }), {
				target: { kind: "converted", value: folderChoice(world) },
			});
			const radius = await hooks.convert(thing, {
				target: given({ type: "radius", settings: {} }),
				enabled: given(true),
			});
			assert.deepEqual(
				[radius?.target, radius?.enabled].map((one) => (one?.kind === "leftOut" ? one.why.key : one?.kind)),
				["policyNameOrganization", "policyWaitsForTarget"],
			);
			assert.deepEqual(
				await hooks.convert(thing, { target: given({ type: "radius", settings: {} }, true), enabled: given(true) }),
				{
					target: { kind: "leftOut", why: radius!.target!.kind === "leftOut" ? radius!.target!.why : undefined },
					enabled: { kind: "converted", value: true },
				},
				"a target pushed already: on goes",
			);
		});
	});

	it("leaves out a target whose machine reference is malformed, and nothing beside it: off still goes", async () => {
		await withBackup(async (world) => {
			const { hooks, thing } = await hooksOf(world);
			const target = given({ type: "folder", settings: { machine: {}, path: world.folder } });
			const got = await hooks.convert(thing, { target, enabled: given(false) });
			assert.deepEqual(
				[got?.target?.kind === "leftOut" && got.target.why.key, got?.enabled],
				["policyMachineByKey", { kind: "converted", value: false }],
			);
		});
	});

	it("fails an unreachable target and the on that waits for it, leaving backup off", async () => {
		await withBackup(async (world) => {
			const { hooks, thing } = await hooksOf(world);
			const missing = folderChoice(world, join(world.folder, "missing"));
			const answers = await hooks.apply(thing, { enabled: true, target: missing });
			assert.deepEqual(
				[answers.target?.kind, answers.enabled?.kind],
				["failed", "failed"],
				"the target didn't open; on not written",
			);
			assert.deepEqual(await hooks.read(thing), { enabled: false, target: null });
		});
	});

	it("refuses the owner's change of a field the Pi's pi.json locks", async () => {
		await withBackup(async (world) => {
			const kinds = { "pi.backup.backup": { value: { enabled: false }, lock: true } };
			await writeFile(join(world.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(world.t.host, BackupKind.name, "the lock in force");
			const refused = await setEnabled(world, true).then(
				() => "written",
				(error: unknown) => (isChordError(error) ? error.code : String(error)),
			);
			assert.equal(refused, "forbidden");
		});
	});
});
