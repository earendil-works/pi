// An invite link whose row kept no secret (`secret` "", the column's default: a link a store moved in from before links
// kept their secret), opened by the server: it still redeems by its hash and has no link to copy again
// (`inviteLink`), and a link made beside it can be copied again.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { storedRows, world } from "./world.ts";

const INVITES = "pi.things.store:pi.things.invites";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** Clears the stored secret of every invite link of the stopped store in the SQLite file at `path`. */
function forgetSecrets(path: string): void {
	const db = new DatabaseSync(path);
	try {
		db.exec(`UPDATE "${INVITES}" SET "secret" = ''`);
	} finally {
		db.close();
	}
}

describe("an invite link that kept no secret", () => {
	it("redeems and has nothing to copy again; a new one can be copied again", async () => {
		const first = await world(context);
		const before = await first.host.get(ThingsStore, {}, context);
		const pi = (await before.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const old = await before.createInvite({ workspace: pi, role: "viewer", uses: "unlimited", by: BY }, context);
		await first.stop(context);
		forgetSecrets(first.path);
		const w = await world(context, [], { at: first.path });
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			assert.deepEqual(
				storedRows(w.path, "invites").map((row) => [row.invite, row.secret]),
				[[old.invite, ""]],
				"the link has no secret",
			);
			assert.equal(
				await store.inviteLink({ workspace: pi, invite: old.invite }, context),
				null,
				"no link to show for an old one",
			);
			const redeemed = await store.redeemInvite({ link: old.link, name: "Leo" }, context);
			assert.equal(redeemed.kind, "made", "the link still redeems by its hash");
			const made = await store.createInvite({ workspace: pi, role: "viewer", by: BY }, context);
			assert.equal(await store.inviteLink({ workspace: pi, invite: made.invite }, context), made.link);
			assert.deepEqual(w.errors, []);
		} finally {
			await w.close(context);
			await first.close(context);
		}
	});
});
