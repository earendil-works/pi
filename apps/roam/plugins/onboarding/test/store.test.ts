// The onboarding store (`store.ts`) on SQLite alone, across its table's versions. Pins: a store written at version 1
// opens with today's code with a row at a step the tour dropped moved to the one that took its place, a row at a step it
// kept as written, and a craft track row (the track is gone) left out of a person's rows.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { onboardingPlugin } from "../plugin.ts";
import type { TourStep, Track } from "../steps.ts";
import { OnboardingStore, ProgressV1, serveStore } from "../store.ts";

const ANN = ids.person("ann");
const BOB = ids.person("bob");

describe("a store written at version 1 (the tour's steps then)", () => {
	/** The old writer, at the store's own object name, so the table is the same one. */
	const OldStore = onboardingPlugin.local("store", { version: 1, params: {}, members: { put: method(obj({})) } });
	const old = defineFacet((facet) => {
		facet.serve(OldStore, (_params, self) => {
			const rows = self.table(ProgressV1);
			return {
				put: (_args, ctx) =>
					self.tx(async (tx) => {
						// Names today's types no longer have: what version 1's tour wrote.
						tx.put(rows, { person: ANN, track: "coding", step: "instructions" as TourStep, finished: false });
						tx.put(rows, { person: ANN, track: "craft" as Track, step: "share" as TourStep, finished: false });
						tx.put(rows, { person: BOB, track: "coding", step: "make", finished: true });
						return null;
					}, ctx),
			};
		});
	});

	it("opens with today's code: a dropped step moved to its successor, a kept one as written, craft left out", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-onboarding-store-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		await on(path, old, async (at) => (await at.get(OldStore, {}, context)).put({}, context));
		await on(
			path,
			defineFacet((facet) => serveStore(facet)),
			async (at) => {
				const store = await at.get(OnboardingStore, {}, context);
				const ann = await store.progress.ofPerson.page({ person: ANN }, 10, context);
				const bob = await store.progress.ofPerson.page({ person: BOB }, 10, context);
				assert.deepEqual(ann.items, [{ track: "coding", workspace: null, step: "anywhere", finished: false }]);
				assert.deepEqual(bob.items, [{ track: "coding", workspace: null, step: "make", finished: true }]);
			},
		);
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (at: Host<PiRoamPrincipal>) => Promise<unknown>) {
	const opened = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const at = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store: opened,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await at.load([{ name: "onboarding", facet }], context);
		await work(at);
	} finally {
		await at.close(context);
		await opened.close(context);
	}
}
