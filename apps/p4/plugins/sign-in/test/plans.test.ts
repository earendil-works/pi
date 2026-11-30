// The plans of the sign-in plugin's reads (testing.md rule 5), as SQLite runs them: `rows.ofPerson` searches
// `by_person` (in its order: created, then id), `rows.ofIdentity` searches `by_identity`, `rows.all` walks the key in
// its order, none sorts in a temporary B-tree; the writes that look rows up (a revoke, a person's revokes, a
// completion's identity) search the key or an index. Read whole on purpose: the sign-ins at the start (the
// authenticator keeps every sign-in in memory, things-decisions 178).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, createHttp } from "@earendil-works/p4/v1/server";
import { serverCoreFacet } from "../../../src/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { assertPlans, pages, recorded } from "../../things/test/plans.ts";
import { THINGS } from "../../things/test/world.ts";
import { SignInFlow, SignIns } from "../contract.server.ts";
import { runtime, SIGN_IN } from "./support.ts";

const S = "sign-in.sign-ins:sign-in.sign-ins";

describe("the plans of the sign-in plugin's reads", () => {
	it("search their index or the key, and never sort", async () => {
		const recording = recorded(/sign-in\.(sign-ins|flow):/);
		const { ever, plan, plansOf } = recording;
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			// As the server's: one person, one caller on every device.
			principalKey: callerKey,
			store,
			onError: (e) => assert.fail(e.kind),
		});
		const http = createHttp(host, { onError: (error) => assert.fail(String(error)) }, context);
		try {
			await host.load(
				[
					{ name: "chord.http", facet: http.facet },
					THINGS,
					{ name: "p4.server", facet: serverCoreFacet(runtime([])) },
					SIGN_IN,
				],
				context,
			);
			const things = await host.get(ThingsStore, {}, context);
			const signIns = await host.get(SignIns, {}, context);
			const flow = await host.get(SignInFlow, {}, context);
			const by = { kind: "plugin", plugin: "test" } as const;
			const ann = await things.createPerson({ name: "Ann", madeBy: by }, context);
			const ben = await things.createPerson({ name: "Ben", madeBy: by }, context);
			const issue = (person: string, name: string) =>
				signIns.issue(
					{
						principal: { kind: "person", id: person, name },
						provider: "test",
						subject: person,
						label: "a browser",
						kind: "browser",
					},
					context,
				);
			const first = await issue(ann, "Ann");
			await issue(ann, "Ann");
			await issue(ben, "Ben");
			await assertPlans(recording, [
				["rows.ofPerson", pages(signIns.rows.ofPerson, { person: ann }), `${S}:by_person`],
				["rows.ofIdentity", pages(signIns.rows.ofIdentity, { provider: "test", subject: ann }), `${S}:by_identity`],
			]);
			// Every sign-in, in the key's order: a walk of the key from the bookmark on, never a sort.
			for (const read of pages(signIns.rows.all, {})) {
				const plans = await plansOf(read);
				assert.ok(
					plans.every((step) => /^(SCAN t|SEARCH t USING PRIMARY KEY )/.test(step)),
					`rows.all: ${plans.join(" | ")}`,
				);
			}
			// The writes that look rows up (a completion reads its identity by key).
			await flow.identify({ provider: "test", subject: "ben", person: ben }, context);
			for (const write of [
				() => signIns.revoke({ person: ann, id: first.id }, context),
				() => signIns.revokeOf({ persons: [ann] }, context),
				() =>
					flow.complete(
						{ provider: "test", subject: "ben", name: "Ben", makes: "none", label: "a phone", kind: "device" },
						context,
					),
			]) {
				const plans = await plansOf(write);
				for (const step of plans.filter((each) => !/^(LIST SUBQUERY|SCAN json_each)/.test(each))) {
					assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plans.join(" | "));
				}
			}
			// Of everything read since the start, only the load at the start (and `rows.all`) reads the sign-ins whole.
			const scans = [...ever].filter((sql) => plan(sql).some((step) => /^SCAN t( |$)/.test(step)));
			assert.ok(
				scans.length > 0 && scans.every((sql) => sql.includes(`"${S}"`) && !/ WHERE /.test(sql)),
				scans.join(" | "),
			);
		} finally {
			await http.close(context);
			await host.close(context);
			await store.close(context);
		}
	});
});
