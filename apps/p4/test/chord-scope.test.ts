// A Chord call scope from Durable code (`src/api/v1/chord-scope.ts`, Chord design §24): `chord(fn, context)` runs `fn`
// as the worker host's principal when `context` carries the host (`withChordHost`), releases the references `fn` took
// when it settles, ends with `context`, and throws for a context without a host.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	method,
	type P4Principal,
	plugin,
	str,
	withCancel,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { chord, withChordHost } from "@earendil-works/p4/v1/worker";

const testNames = plugin("test");

const Probe = testNames.local("probe", {
	version: 1,
	params: {},
	members: { who: method(undefined, str()), wait: method(undefined, str()) },
});

let host: Host<P4Principal> | undefined;

afterEach(async () => {
	await host?.close(context);
	host = undefined;
});

/** A worker host of session s1 serving the probe: `who` answers its caller's principal, `wait` never answers. */
async function worker(): Promise<Host<P4Principal>> {
	host = createHost<P4Principal>({
		principal: { kind: "worker", session: ids.session("s1") },
		onError: (error) => assert.fail(JSON.stringify(error)),
	});
	const facet = defineFacet((h) =>
		h.serve(Probe, () => ({
			who: async (ctx) => JSON.stringify(ctx.principal),
			wait: (ctx) =>
				new Promise<string>((_resolve, reject) =>
					ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason), { once: true }),
				),
		})),
	);
	await host.load([{ name: "test", facet }], context);
	return host;
}

describe("chord()", () => {
	it("runs as the worker's principal and releases the references it took when it settles", async () => {
		const scoped = withChordHost(await worker(), context);
		let held: { readonly state: { readonly value: { readonly kind: string } } } | undefined;
		const who = await chord(async (ctx) => {
			const probe = await ctx.get(Probe, {});
			held = probe;
			return probe.who(ctx);
		}, scoped);
		assert.deepEqual(JSON.parse(who), { kind: "worker", session: "s1" });
		assert.equal(held?.state.value.kind, "ended");
	});

	it("rejects when its context aborts", async () => {
		const { context: cancelled, cancel } = withCancel(withChordHost(await worker(), context));
		const call = chord(async (ctx) => (await ctx.get(Probe, {})).wait(ctx), cancelled);
		setTimeout(() => cancel(new Error("stop")), 10);
		await assert.rejects(call);
	});

	it("throws for a context without the worker's host", () => {
		assert.throws(() => chord(async () => null, context), /no worker host/);
	});
});
