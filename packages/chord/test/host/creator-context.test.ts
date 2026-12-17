// Tests of an object's context (`CreatorContext`, design §6 "What an object keeps of its creator"): its creator's
// without the signal until the cut, then the creator's telemetry only. What objects do with it (old work in their first
// activation, nothing of the creator kept afterwards) is tested with the object (object.test.ts).

import { InMemoryTelemetryContext, NOOP_TELEMETRY_CONTEXT } from "@earendil-works/pi-telemetry";
import { describe, expect, it } from "vitest";
import {
	BACKGROUND_CONTEXT,
	createContextKey,
	withAbortSignal,
	withContextValue,
	withTelemetry,
} from "../../src/context/index.ts";
import { CreatorContext } from "../../src/host/creator-context.ts";

const CREATOR = createContextKey<object>("test.creator");

describe("CreatorContext: what an object keeps of the context it was made under", () => {
	it("answers as its creator's, without the creator's signal, until the cut", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const span = await telemetry.startSpan({ name: "creator" }, (span) => span);
		const creator = { kind: "creator" };
		const made = withContextValue(
			CREATOR,
			creator,
			withAbortSignal(new AbortController().signal, withTelemetry(span, BACKGROUND_CONTEXT)),
		);
		const context = new CreatorContext(made);
		expect([context.value(CREATOR), context.abortSignal, context.telemetry]).toEqual([creator, undefined, span]);
		// What is derived from it looks up through it.
		const derived = withAbortSignal(new AbortController().signal, context);
		expect(derived.value(CREATOR)).toBe(creator);
		context.cut();
		expect([context.value(CREATOR), context.abortSignal, context.telemetry]).toEqual([undefined, undefined, span]);
		expect([derived.value(CREATOR), derived.telemetry]).toEqual([undefined, span]);
		// Once: a second cut changes nothing.
		context.cut();
		expect(context.telemetry).toBe(span);
	});

	it("keeps nothing of a creator without a recording adapter", () => {
		const context = new CreatorContext(withContextValue(CREATOR, {}, BACKGROUND_CONTEXT));
		context.cut();
		expect([context.value(CREATOR), context.telemetry]).toEqual([undefined, NOOP_TELEMETRY_CONTEXT]);
		expect(String(context)).toBe("[Context BACKGROUND_CONTEXT].Creator");
	});
});
