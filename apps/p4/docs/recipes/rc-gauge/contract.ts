// The meter interface (`acme.gauge.meter`: a level from 0 to 100 everyone let in reads, Read for its
// readers) and the gauge plugin's own kind implementing it: a manual meter people set by hand (its Set tick, its own
// store).
import { editor, type IdOf, int, method, obj, participant, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { gaugePlugin } from "./plugin.ts";

/** A meter, whatever measures it: its level, read through Read. */
export const MeterV1 = gaugePlugin.interface("meter", {
	version: 1,
	state: { level: int({ min: 0, max: 100 }) },
	ticks: { read: { label: messages.message("tickRead"), gives: ["level"], atLeast: viewer } },
	defaultTicks: { everyone: ["read"], agents: ["read"] },
});

/** A meter's id, whatever its kind: a thing implementing `acme.gauge.meter`. */
export type MeterId = IdOf<typeof MeterV1>;
export const MeterId = str<MeterId>();

/** A meter set by hand: the interface's level and Read, plus its own Set. */
export const ManualMeter = gaugePlugin.thing("manual", {
	implements: MeterV1,
	version: 1,
	makers: "people",
	make: { atLeast: editor, for: "people" },
	methods: {
		setLevel: method(obj({ level: int({ min: 0, max: 100 }) })),
		/** Sets the level to another meter's in the same workspace: refused unless the caller may read that one. */
		copyFrom: method(obj({ meter: MeterId })),
	},
	ticks: {
		set: {
			label: messages.message("tickSet"),
			for: "people",
			gives: ["read", "setLevel", "copyFrom"],
			atLeast: participant,
		},
	},
});
