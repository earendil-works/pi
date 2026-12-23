// What the people pages' component tests do to a case's server beside its things: a person's sign-ins, a group a
// plugin's roster syncs, and a link of before secrets were kept.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BACKGROUND_CONTEXT as context, type GroupId, type PersonId } from "@earendil-works/pi-roam/v1";
import { People } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { caseServer } from "../../src/api/v1/testing/in-page/case-server.ts";

/** Signs `person`, named `name`, in once more, as the browser `label`. */
export async function signedIn(person: PersonId, name: string, label: string): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		await signIns.issue({ person, name, provider: "test", subject: person, label, kind: "browser" }, ctx);
	}, context);
}

/** Clears the kept secret of invite link `invite`, as a link's made before secrets were kept is: no API leaves one so. */
export async function forgetSecret(invite: string): Promise<void> {
	const db = new DatabaseSync(join(caseServer().dataDir, "server", "store.sqlite"));
	try {
		db.exec("PRAGMA busy_timeout = 5000");
		const { changes } = db
			.prepare('UPDATE "pi.things.store:pi.things.invites" SET "secret" = \'\' WHERE "invite" = ?')
			.run(invite);
		if (changes !== 1) throw new Error(`forgetSecret: ${changes} links are ${invite}`);
	} finally {
		db.close();
	}
}

/** The roster probe's roster (`test/plugins/roster-probe`). */
const ROSTER = { plugin: ids.plugin("roam-test-roster-probe"), provider: "test", scope: "example" };

/** Syncs the roster probe's group `name` with `person`, named `personName`, in it; answers the group. */
export async function syncedGroup(name: string, person: PersonId, personName: string): Promise<GroupId> {
	return caseServer().host.root(async (ctx) => {
		const people = await ctx.get(People, {});
		await people.syncPluginPeople(
			{ source: ROSTER, members: [{ subject: "member", name: personName, person }] },
			ctx,
		);
		await people.syncPluginGroups({ source: ROSTER, groups: [{ subject: "group", name, members: ["member"] }] }, ctx);
		return `synced-groups/${ROSTER.plugin}/${ROSTER.provider}/${ROSTER.scope}/group` as GroupId;
	}, context);
}
