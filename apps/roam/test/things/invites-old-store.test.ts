// A store written with version 1 of the invites table (`pi.things.invites`, before links kept their secret), opened by
// the server: the table migrates, an old link still redeems by its hash and has no link to copy again (`secret` ""),
// and a link made after the migration can be copied again (`inviteLink`).

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { Invites, InvitesV1 } from "../../src/things/people.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { storedRows, world } from "./world.ts";

const INVITES = "pi.things.store:pi.things.invites";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** Rewrites the stopped store in the SQLite file at `path` to version 1's invites table, its rows kept. */
function writeVersion1(path: string): void {
	const db = new DatabaseSync(path);
	try {
		db.exec(`ALTER TABLE "${INVITES}" DROP COLUMN "secret"`);
		db.exec(`UPDATE "${INVITES}" SET "$v" = 1`);
		db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`).run(
			INVITES,
			JSON.stringify({
				table: INVITES,
				version: InvitesV1.version,
				state: "ready",
				columns: InvitesV1.record,
				key: InvitesV1.key,
				fingerprint: InvitesV1.fingerprint,
				indexes: Object.fromEntries(InvitesV1.indexes),
			}),
		);
	} finally {
		db.close();
	}
}

describe("a store with version 1 of the invites table", () => {
	it("opens: an old link redeems and has nothing to copy again; a new one can be copied again", async () => {
		const first = await world(context);
		const before = await first.host.get(ThingsStore, {}, context);
		const pi = (await before.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const old = await before.createInvite({ workspace: pi, role: "viewer", uses: "unlimited", by: BY }, context);
		await first.stop(context);
		writeVersion1(first.path);
		const w = await world(context, [], { at: first.path });
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			assert.deepEqual(
				storedRows(w.path, "invites").map((row) => [row.invite, row.secret]),
				[[old.invite, ""]],
				"the old link migrated with no secret",
			);
			assert.equal(
				await store.inviteLink({ workspace: pi, invite: old.invite }, context),
				null,
				"no link to show for an old one",
			);
			const redeemed = await store.redeemInvite({ link: old.link, name: "Leo" }, context);
			assert.equal(redeemed.kind, "made", "the old link still redeems by its hash");
			const made = await store.createInvite({ workspace: pi, role: "viewer", by: BY }, context);
			assert.equal(await store.inviteLink({ workspace: pi, invite: made.invite }, context), made.link);
			assert.equal(Invites.version, 2);
			assert.deepEqual(w.errors, []);
		} finally {
			await w.close(context);
			await first.close(context);
		}
	});
});
