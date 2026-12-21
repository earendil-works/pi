// A Chord call scope from Durable code (`src/api/v1/worker/chord-scope.ts`, Chord design §24): `chord(fn, context)`
// runs `fn` as the worker host's principal when `context` carries the host (`withChordHost`), releases the references
// `fn` took when it settles, ends with `context`, and throws for a context without a host. `hold(Type, params,
// context)` keeps one reference until `context` aborts (a child's abort releases its holds, not its siblings'), and
// throws before holding for a context without the host, without an abort signal, or aborted already.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	method,
	type PiRoamPrincipal,
	plugin,
	str,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { chord, hold, withChordHost } from "@earendil-works/pi-roam/v1/worker";

const testNames = plugin("test");

const Probe = testNames.local("probe", {
	version: 1,
	params: {},
	members: { who: method(undefined, str()), wait: method(undefined, str()) },
});

let host: Host<PiRoamPrincipal> | undefined;

afterEach(async () => {
	await host?.close(context);
	host = undefined;
});

/** A worker host of session s1 serving the probe: `who` answers its caller's principal, `wait` never answers. */
async function worker(): Promise<Host<PiRoamPrincipal>> {
	host = createHost<PiRoamPrincipal>({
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

describe("hold()", () => {
	it("holds as the worker until its context aborts, then releases", async () => {
		const { context: scope, cancel } = withCancel(withChordHost(await worker(), context));
		const probe = hold(Probe, {}, scope);
		assert.deepEqual(JSON.parse(await probe.who(scope)), { kind: "worker", session: "s1" });
		cancel();
		assert.equal(probe.state.value.kind, "ended");
	});

	it("a child context's abort releases its holds and not its siblings'", async () => {
		const { context: parent } = withCancel(withChordHost(await worker(), context));
		const one = withCancel(parent);
		const two = withCancel(parent);
		const first = hold(Probe, {}, one.context);
		const second = hold(Probe, {}, two.context);
		await second.who(two.context);
		one.cancel();
		assert.equal(first.state.value.kind, "ended");
		assert.notEqual(second.state.value.kind, "ended");
		assert.deepEqual(JSON.parse(await second.who(two.context)), { kind: "worker", session: "s1" });
		two.cancel();
		assert.equal(second.state.value.kind, "ended");
	});

	it("throws before holding without the worker's host, without an abort signal, or aborted already", async () => {
		const scoped = withChordHost(await worker(), context);
		assert.throws(() => hold(Probe, {}, withCancel(context).context), /no worker host/);
		// The background context carries no abort signal.
		assert.throws(() => hold(Probe, {}, scoped), /no abort signal/);
		const { context: aborted, cancel } = withCancel(scoped);
		cancel();
		assert.throws(() => hold(Probe, {}, aborted), /aborted already/);
	});
});
