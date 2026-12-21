// The identities over a store their version 1 wrote (data.md, "The test every change needs"): rows of
// `pi.sign-in.identities` version 1 read at version 2, a person's by `by_person` (`identities.ofPerson`), each still
// mapping its identity to its person (`personOf`'s read, by the key).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	method,
	obj,
	openStore,
	PersonId,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { SignInFlow } from "../contract.server.ts";
import { IdentitiesV1 } from "../flow.ts";
import { signInPlugin } from "../plugin.ts";
import { signInWorld } from "./support.ts";

/** Version 1 writes through an object of the flow's own name, so the table is the same one. */
const OldFlow = signInPlugin.local("flow", {
	version: 1,
	params: {},
	members: { put: method(obj({ provider: str(), subject: str(), person: PersonId })) },
});

/** The old flow's server facet: writes an identity's row as version 1 did. */
const oldFacet = defineFacet((host) => {
	host.serve(OldFlow, (_params, self) => {
		const identities = self.table(IdentitiesV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(identities, row);
					return null;
				}, ctx),
		};
	});
});

describe("a version 1 store of identities", () => {
	it("reads a person's identities at version 2 by person, each still their person's", async () => {
		const folder = await mkdtemp(join(tmpdir(), "sign-in-"));
		const path = join(folder, "store.db");
		const ann = ids.person("ann");
		const ben = ids.person("ben");
		try {
			const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
			const host = createHost<PiRoamPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				principalKey: callerKey,
				store,
				onError: (error) => assert.fail(error.kind),
			});
			try {
				await host.load([{ name: "pi.sign-in", facet: oldFacet }], context);
				const old = await host.get(OldFlow, {}, context);
				await old.put({ provider: "radius", subject: "user-ann", person: ann }, context);
				await old.put({ provider: "test", subject: "ann", person: ann }, context);
				await old.put({ provider: "radius", subject: "user-ben", person: ben }, context);
			} finally {
				await host.close(context);
				await store.close(context);
			}
			const w = await signInWorld(context, [], { at: path });
			try {
				const flow = await w.host.get(SignInFlow, {}, context);
				const { items } = await flow.identities.ofPerson.page({ person: ann }, 10, context);
				assert.deepEqual(items, [
					{ provider: "radius", subject: "user-ann", person: ann },
					{ provider: "test", subject: "ann", person: ann },
				]);
			} finally {
				await w.close(context);
			}
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	});
});
