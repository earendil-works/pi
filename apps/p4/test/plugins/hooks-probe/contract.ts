// The hooks probe's kind and texts (`test/plugins/hooks-probe/`): a bell, whose Hear tick gives its event `rang` and
// its state `rings` (the rings its caller's binding counted), and whose Pull tick gives `ring` (one more ring, the
// event fired; refused with a message of the probe's own when asked to). The texts' first catalog is English; the web
// facet adds a partial `de-AT` and `de` (`PARTIAL`), for the language's chain; and the probe's preference `Flag` and
// Selection `Places`. Data only: every facet imports it.

import { bool, editor, int, method, obj, opt, participant, type Translation } from "@earendil-works/p4/v1";
import { Place } from "../../../src/api/v1/testing/places/contract.ts";
import { hooksProbePlugin } from "./plugin.ts";

/** The probe's texts, in English. */
export const messages = hooksProbePlugin.messages({
	en: {
		kindTitle: "Bell",
		view: "Bell",
		tickHear: "Hear",
		tickPull: "Pull",
		tooLoud: "Too loud to ring",
		chain1: "one",
		chain2: "two",
		chain3: "three",
	},
});

/** Partial catalogs of the probe's texts: `chain1` in `de-AT` and `de`, `chain2` in `de` only, `chain3` in neither. */
export const PARTIAL: readonly Translation[] = [
	{ namespace: messages.namespace, locale: "de-AT", messages: { chain1: "oans" } },
	{ namespace: messages.namespace, locale: "de", messages: { chain1: "eins", chain2: "zwei" } },
];

/**
 * A bell: Hear (Editor) gives its event and its count, Pull (Participant) rings it. The hooks world gives its person a
 * Viewer row on each bell (neither) unless a test names a role.
 */
export const BellKind = hooksProbePlugin.thing("bell", {
	make: { atLeast: "editor" },
	version: 1,
	views: [hooksProbePlugin.view("bell")],
	state: {
		/** How many times the caller's binding rang. */
		rings: int(),
	},
	methods: {
		/** Rings once more (the event fired) and answers the count; `refuse` refuses with `tooLoud`. */
		ring: method(obj({ refuse: opt(bool()) }), int()),
	},
	events: {
		/** A ring, with the count it made. */
		rang: obj({ n: int() }),
	},
	ticks: {
		hear: { label: messages.message("tickHear"), gives: ["rang", "rings"], atLeast: editor },
		pull: { label: messages.message("tickPull"), gives: ["ring"], atLeast: participant },
	},
	input: obj({}),
});

/** A preference of the probe's own, for `usePreference` (the identity probe). */
export const Flag = hooksProbePlugin.preference<boolean>("flag", { version: 1, schema: bool(), default: false });

/**
 * The places right in a workspace, by name: a Selection of the probe's own, for `useSelection` (the identity probe). Of
 * a workspace kind: a Selection of thing kinds is its owners' alone.
 */
export const Places = hooksProbePlugin.selection("places", {
	kinds: [Place],
	depth: "here",
	sort: [{ by: "name", dir: "asc" }],
});
