// Each kind's summary in use (`summaries.ts`), judged against the form recorded for it (a cached table) at every
// registration, synchronously: no form or the same follows, a higher version follows and is recorded, a lower one or a
// changed shape at one version is refused (the one before stays; none after a restart); a kind gone has none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineSummary, int, obj, opt, str } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { Summaries } from "../summaries.ts";
import { probe } from "./world-probe.ts";

/** A chat's summary: version `version` of shape `shape` ("turns" or "words"). */
const chat = (version: number, shape: "turns" | "words" = "turns") =>
	defineSummary({
		version,
		schema: shape === "turns" ? obj({ turns: opt(int()) }) : obj({ words: opt(str()) }),
		fields: [],
		...(version > 1 ? { migrate: (old: unknown) => old as never } : {}),
	});

const KIND = "test.chat";

/** A probe's summaries (its World's) with the forms it recorded, and a console catching reports. */
async function judged(t: Parameters<typeof probe>[0]) {
	const p = await probe(t);
	const reports = t.mock.method(console, "error", () => {});
	const recorded = () => p.caches.forms.get({ kind: KIND });
	/** Once kind `KIND`'s recorded form is at `version`. */
	const recordedAt = (version: number) =>
		eventually(
			() => Promise.resolve(recorded()?.version),
			(at) => at === version,
		);
	return { ...p, reports, recorded, recordedAt };
}

describe("a kind's summary judged at registration", () => {
	it("follows with no form recorded, and records it; the same shape built anew follows with no new record", async (t) => {
		const { summaries, recorded, recordedAt, reports } = await judged(t);
		const first = chat(1);
		assert.equal(summaries.judge(KIND, first, context), true);
		assert.equal(summaries.of(KIND), first);
		await recordedAt(1);
		const form = recorded();
		const again = chat(1);
		assert.equal(summaries.judge(KIND, again, context), true);
		assert.equal(summaries.of(KIND), again);
		assert.equal(recorded(), form);
		assert.equal(reports.mock.callCount(), 0);
	});

	it("refuses a changed shape at one version and a lower version: the one before stays, reported", async (t) => {
		const { summaries, recordedAt, reports } = await judged(t);
		const two = chat(2);
		summaries.judge(KIND, two, context);
		await recordedAt(2);
		assert.equal(summaries.judge(KIND, chat(2, "words"), context), false);
		assert.equal(summaries.judge(KIND, chat(1), context), false);
		assert.equal(summaries.of(KIND), two);
		assert.equal(reports.mock.callCount(), 2);
	});

	it("follows a higher version and records it", async (t) => {
		const { summaries, recordedAt } = await judged(t);
		summaries.judge(KIND, chat(1), context);
		await recordedAt(1);
		const next = chat(2, "words");
		assert.equal(summaries.judge(KIND, next, context), true);
		assert.equal(summaries.of(KIND), next);
		await recordedAt(2);
	});

	it("judges a declaration against the form chosen while its record is on its way, not the older one cached", async (t) => {
		const { summaries, recorded, recordedAt } = await judged(t);
		summaries.judge(KIND, chat(1), context);
		await recordedAt(1);
		const two = chat(2);
		summaries.judge(KIND, two, context);
		// Before version 2's record committed: another shape at version 2 is refused against it.
		assert.equal(recorded()?.version, 1);
		assert.equal(summaries.judge(KIND, chat(2, "words"), context), false);
		assert.equal(summaries.of(KIND), two);
		await recordedAt(2);
	});

	it("a kind gone has none in use; back with its recorded form it follows", async (t) => {
		const { summaries, recordedAt } = await judged(t);
		summaries.judge(KIND, chat(1), context);
		await recordedAt(1);
		assert.deepEqual(summaries.notify(new Map(), context), [KIND]);
		assert.equal(summaries.of(KIND), undefined);
		const back = chat(1);
		assert.deepEqual(summaries.notify(new Map([[KIND, back]]), context), [KIND]);
		assert.equal(summaries.of(KIND), back);
	});

	it("a later registration of the declaration in use records its form after a failed record", async (t) => {
		const { caches, self, tables, reports } = await judged(t);
		let attempts = 0;
		const summaries = new Summaries(caches.forms, async (kind, form, ctx) => {
			attempts++;
			if (attempts === 1) throw new Error("the store refused the record");
			await self.tx(async (tx) => tx.put(tables.summaryForms, { kind, ...form }), ctx);
		});
		const declared = chat(1);
		summaries.notify(new Map([[KIND, declared]]), context);
		await eventually(
			() => Promise.resolve(reports.mock.callCount()),
			(n) => n === 1,
		);
		assert.equal(caches.forms.get({ kind: KIND }), undefined);
		// The same declaration registered again (a registry's next value): its form recorded now.
		summaries.notify(new Map([[KIND, declared]]), context);
		await eventually(
			() => Promise.resolve(caches.forms.get({ kind: KIND })?.version),
			(version) => version === 1,
		);
		assert.equal(attempts, 2);
	});

	it("after a restart a refused declaration has none in use: the recorded form is the history", async (t) => {
		const { summaries, caches, self, tables, recordedAt } = await judged(t);
		summaries.judge(KIND, chat(2), context);
		await recordedAt(2);
		// The next store attempt's summaries over the same recorded forms.
		const next = new Summaries(caches.forms, (kind, form, ctx) =>
			self.tx(async (tx) => tx.put(tables.summaryForms, { kind, ...form }), ctx),
		);
		assert.equal(next.judge(KIND, chat(1), context), false);
		assert.equal(next.of(KIND), undefined);
		assert.equal(next.judge(KIND, chat(2, "words"), context), false);
		assert.equal(next.of(KIND), undefined);
		assert.equal(next.judge(KIND, chat(2), context), true);
	});
});
