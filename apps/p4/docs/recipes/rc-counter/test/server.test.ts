// The counter kind on the server: Write increments and the count follows; a Viewer reads it and can't increment.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { type KindServer, kindServer } from "../../../../test/things/kind-server.ts";
import { within } from "../../../../test/until.ts";
import { CounterKind } from "../contract.ts";
import { counterPlugin } from "../plugin.ts";
import counterServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof CounterKind>;
beforeEach(async () => {
	k = await kindServer({ name: counterPlugin.name, root: ROOT, server: counterServer }, CounterKind, context);
});
afterEach(() => k.close());

it("increments for a Participant (Write)", async () => {
	const ann = await k.person("Ann");
	const counter = await k.thingIn(k.pi);
	await k.role(k.pi, counter, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, counter, async (ref, ctx) => {
		await ref.increment!(ctx);
		await ref.increment!(ctx);
		await until(ref.count!, (count) => count === 2, within("the count", ctx));
	});
});

it("lets a Viewer read the count, not increment it", async () => {
	const ann = await k.person("Ann");
	const counter = await k.thingIn(k.pi);
	await k.role(k.pi, counter, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, counter, async (ref, ctx) => {
		assert.equal(ref.increment, undefined);
		await until(ref.count!, (count) => count === 0, within("the count", ctx));
	});
});
