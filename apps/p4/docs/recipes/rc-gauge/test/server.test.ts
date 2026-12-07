// The meter interface: a manual meter implements it (the interface's level and Read merged with its own Set), and
// server code holds it through the interface without naming its kind.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, ticksOf, until } from "@earendil-works/p4/v1";
import { type KindServer, kindServer, refused } from "../../../../plugins/things/test/kind-server.ts";
import { within } from "../../../../test/until.ts";
import { GaugeAlarm } from "../alarm.ts";
import { ManualMeter } from "../contract.ts";
import { gaugePlugin } from "../plugin.ts";
import gaugeServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof ManualMeter>;
beforeEach(async () => {
	k = await kindServer({ name: gaugePlugin.name, root: ROOT, server: gaugeServer }, ManualMeter, context);
});
afterEach(() => k.close());

describe("a kind implementing an interface", () => {
	it("has the interface's tick merged with its own", () => {
		assert.deepEqual(
			ticksOf(ManualMeter.contract)
				.map(({ name }) => name)
				.toSorted(),
			["read", "set"],
		);
	});

	it("is held through the interface by server code", async () => {
		const ann = await k.person("Ann");
		const meter = await k.thingIn(k.pi);
		await k.tick(k.pi, meter, { kind: "person", person: ann.person }, "set", true);
		await k.holding(ann, k.pi, meter, (ref, ctx) => ref.setLevel!({ level: 95 }, ctx));
		const alarm = await k.host.get(GaugeAlarm, {}, context);
		assert.equal(await alarm.high({ workspace: k.pi, meter }, context), true);
	});
});

describe("a method naming another thing", () => {
	it("copies another meter's level only when the caller may read that meter", async () => {
		const ann = await k.person("Ann");
		const [mine, other] = [await k.thingIn(k.pi), await k.thingIn(k.pi)];
		const annParty = { kind: "person", person: ann.person } as const;
		await k.tick(k.pi, mine, annParty, "set", true);
		await k.tick(k.pi, other, annParty, "set", true);
		await k.holding(ann, k.pi, other, (ref, ctx) => ref.setLevel!({ level: 40 }, ctx));
		await k.tick(k.pi, other, annParty, "set", false);
		await k.tick(k.pi, other, annParty, "read", false);
		await k.holding(ann, k.pi, mine, async (ref, ctx) => {
			await refused(ref.copyFrom!({ meter: other }, ctx), "forbidden", "mayNotRead");
		});
		await k.tick(k.pi, other, annParty, "read", true);
		await k.holding(ann, k.pi, mine, async (ref, ctx) => {
			await ref.copyFrom!({ meter: other }, ctx);
			await until(ref.level!, (level) => level === 40, within("the copied level", ctx));
		});
	});
});
