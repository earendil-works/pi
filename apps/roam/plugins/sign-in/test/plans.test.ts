// The plans of the sign-in plugin's reads (testing.md rule 6), as SQLite runs them: the start reads the earliest
// sign-in by `by_last_used` (the idle routine's live query) and nothing whole; a request's token is one read, a search
// of the key; `rows.ofPersonByLastUse` searches `by_person_last_used` (backwards: the latest used first),
// `rows.ofIdentity` `by_identity`, `identities.ofPerson` `by_person`, `rows.all` walks the key in its order, none sorts in a temporary B-tree; the writes
// that look rows up (a revoke, a person's revokes, a completion's identity) search the key or an index. Only `rows.all`
// reads the sign-ins whole (nothing of the table is kept in memory, things-decisions 178).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	openStore,
	type PersonId,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, createHttp } from "@earendil-works/pi-roam/v1/server";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { serverCoreFacet } from "../../../test/base.ts";
import { assertPlans, pages, recorded } from "../../../test/things/plans.ts";
import { THINGS } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { SignInFlow, SignIns } from "../contract.server.ts";
import { runtime, SIGN_IN } from "./support.ts";

const S = "pi.sign-in.sign-ins:pi.sign-in.sign-ins";

/** The identities' table, as SQLite names it. */
const F = "pi.sign-in.flow:pi.sign-in.identities";

/** Whether plan step `step` reads the sign-ins whole: a walk of the table not in an index's order. */
const whole = (step: string) => /^SCAN t( |$)/.test(step) && !step.startsWith(`SCAN t USING INDEX ${S}:by_last_used`);

describe("the plans of the sign-in plugin's reads", () => {
	it("search their index or the key, and never sort", async () => {
		const recording = recorded(/pi\.sign-in\.(sign-ins|flow):/);
		const { ever, reads, runs, plan, plansOf } = recording;
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<PiRoamPrincipal>({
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
					{ name: "pi.server", facet: serverCoreFacet(runtime([])) },
					SIGN_IN,
				],
				context,
			);
			const signIns = await host.get(SignIns, {}, context);
			const flow = await host.get(SignInFlow, {}, context);
			// The start, through the idle routine's first read (the earliest sign-in by `by_last_used`, then it waits):
			// nothing read whole, nothing sorted.
			const ofSignIns = (sql: string) => sql.includes(`"${S}"`);
			const started = await eventually(
				() => [...reads].filter(ofSignIns),
				(read) => read.some((sql) => plan(sql).some((step) => step.includes(`${S}:by_last_used`))),
			);
			for (const sql of started) {
				const steps = plan(sql);
				assert.ok(
					!steps.some((step) => whole(step) || step.includes("TEMP B-TREE")),
					`the start: ${steps.join(" | ")}`,
				);
			}
			const ann = (await person({ host }, { name: "Ann" }, context)).person;
			const ben = (await person({ host }, { name: "Ben" }, context)).person;
			const issue = (person: PersonId, name: string) =>
				signIns.issue(
					{
						person: person,
						name,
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
			// Each issue changed the idle routine's live query of the earliest sign-in, which reads `by_last_used` again
			// in the store's queue: a write queued after it ends after that read, so nothing of it lands among the
			// recorded reads below.
			await signIns.revokeOf({ persons: [] }, context);
			// A request's token: one physical read, its sign-in's row by key (in the transaction that would write its last
			// use), nothing else.
			runs.length = 0;
			await signIns.verify(first.token, context);
			const checked = runs.filter(ofSignIns);
			assert.equal(checked.length, 1, `a token's check: ${checked.join(" | ")}`);
			const keyed = plan(checked[0]!);
			assert.ok(
				keyed.length === 1 && keyed[0]!.startsWith(`SEARCH ${S} USING PRIMARY KEY `),
				`a token's check: ${keyed.join(" | ")}`,
			);
			// Two identities of Ann's, so her identities' read has a second page.
			await flow.identify({ provider: "test", subject: "ann-1", person: ann }, context);
			await flow.identify({ provider: "test", subject: "ann-2", person: ann }, context);
			await assertPlans(recording, [
				[
					"rows.ofPersonByLastUse",
					pages(signIns.rows.ofPersonByLastUse, { person: ann }),
					`${S}:by_person_last_used`,
				],
				["rows.ofIdentity", pages(signIns.rows.ofIdentity, { provider: "test", subject: ann }), `${S}:by_identity`],
				["identities.ofPerson", pages(flow.identities.ofPerson, { person: ann }), `${F}:by_person`],
			]);
			// Every sign-in, in the key's order: a walk of the key from the bookmark on, never a sort.
			const readWhole = new Set<string>();
			for (const read of pages(signIns.rows.all, {})) {
				for (const plan of await plansOf(read)) {
					assert.ok(
						plan.every((step) => /^(SCAN t|SEARCH t USING PRIMARY KEY )/.test(step)),
						`rows.all: ${plan.join(" | ")}`,
					);
				}
				for (const sql of reads) readWhole.add(sql);
			}
			// The writes that look rows up (a completion reads its identity by key).
			await flow.identify({ provider: "test", subject: "ben", person: ben }, context);
			for (const write of [
				() => signIns.revoke({ person: ann, signIn: first.signIn }, context),
				() => signIns.revokeOf({ persons: [ann] }, context),
				() =>
					flow.complete(
						{ provider: "test", subject: "ben", name: "Ben", makes: "none", label: "a phone", kind: "device" },
						context,
					),
			]) {
				for (const plan of await plansOf(write)) {
					// The count by person's cache reads its written rows back with their keys bound as one JSON array
					// (`json_each`, aliased `j`): a scan of that array only, each row searched by the key.
					for (const step of plan.filter(
						(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE)/.test(each),
					)) {
						// A completion's issue wakes the idle check: its ordered walk of `by_last_used` from the start.
						const walk = step.startsWith(`SCAN t USING INDEX ${S}:by_last_used`);
						assert.ok(
							(walk || /^SEARCH \S+ USING /.test(step)) && !step.includes("TEMP B-TREE"),
							plan.join(" | "),
						);
					}
				}
			}
			// Of everything read since the start, only `rows.all` reads the sign-ins whole; the idle routine walks
			// `by_last_used` from its start (its earliest row, the rows due).
			const scans = [...ever].filter(
				(sql) => ofSignIns(sql) && !readWhole.has(sql) && plan(sql).some((step) => whole(step)),
			);
			assert.deepEqual(scans, []);
		} finally {
			await http.close(context);
			await host.close(context);
			await store.close(context);
		}
	});
});
