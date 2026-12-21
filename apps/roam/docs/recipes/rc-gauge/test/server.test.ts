// The meter interface: a manual meter implements it (the interface's level and Read merged with its own Set), and
// server code holds it through the interface without naming its kind.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	obj,
	plugin,
	ticksOf,
	until,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { GaugeAlarm } from "../alarm.ts";
import { ManualMeter, type MeterId, MeterV1 } from "../contract.ts";
import { gaugePlugin } from "../plugin.ts";
import gaugeServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Another plugin's meter: a weather sensor implementing `acme.gauge.meter`, its level always 70. */
const Sensor = plugin("acme.weather").thing("sensor", { implements: MeterV1, version: 1, ticks: {}, input: obj({}) });

/** The weather plugin's server facet: a sensor reads 70. */
const WEATHER = {
	name: "acme-weather",
	facet: defineFacet((host) => {
		thingServer(host, Sensor, { implement: () => ({ level: () => constant(70) }) });
	}),
};

let k: KindServer<typeof ManualMeter>;
beforeEach(async () => {
	k = await kindServer({ name: gaugePlugin.name, root: ROOT, server: gaugeServer }, ManualMeter, context, [WEATHER]);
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
		await k.holding(ann, k.pi, other, (ref, ctx) => ref.setLevel!({ level: 40 }, ctx));
		// Her own None row on the other meter: she may not read it.
		await k.role(k.pi, other, annParty, "none");
		await k.holding(ann, k.pi, mine, async (ref, ctx) => {
			await refused(ref.copyFrom!({ meter: other }, ctx), "forbidden", "mayNotRead");
		});
		// A Viewer of it: she reads it, and copies its level.
		await k.role(k.pi, other, annParty, "viewer");
		await k.holding(ann, k.pi, mine, async (ref, ctx) => {
			await ref.copyFrom!({ meter: other }, ctx);
			await until(ref.level!, (level) => level === 40, within("the copied level", ctx));
		});
	});

	// Page audit round 2 (recipes B1): the level was read from the gauge's own store, so another kind's meter copied 0.
	it("copies the level of a meter of another kind, read through the interface", async () => {
		const ann = await k.person("Ann");
		const mine = await k.thingIn(k.pi);
		const by = { kind: "plugin", plugin: ids.plugin("acme.weather") } as const;
		const sensor = await k.things.make({ kind: Sensor.name, name: "Roof", workspace: k.pi, input: {}, by }, context);
		await k.holding(ann, k.pi, mine, async (ref, ctx) => {
			// A sensor implements the meter interface: its id is a meter's.
			await ref.copyFrom!({ meter: sensor as MeterId }, ctx);
			await until(ref.level!, (level) => level === 70, within("the sensor's level", ctx));
		});
	});
});
