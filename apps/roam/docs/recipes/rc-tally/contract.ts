// The tally kind (`acme.tally.tally`): a number people and agents count up, with a goal. Anyone, people
// and agents, may make one, starting at an optional count. Read sees the count and the goal and hears each count; Count
// adds and includes Read; Many (Editor, read at the place the tally is counted from) lets Count add more than one at a
// time; Edit (people) sets the goal and includes Read. A new link starts with Count for everyone and
// the agents; a share's guests read. The tally tools (`acme.tally.tools`) are the set a place's agents get their tools over
// tallies from. Also the last count a person saw (a rising mark) and a note entry kind for
// transcripts. Data only: every facet imports it.
import {
	agentTool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	opt,
	participant,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";

/** What the event `counted` carries: the count after the add. */
export const Counted = obj({ count: int() });

/** A tally's one view (`acme.tally.tally`): the token other plugins name it by. */
export const TallyView = tallyPlugin.view("tally");

/** A tally: its count, its goal (0: none), a method per change, and an event per count. */
export const TallyKind = tallyPlugin.thing("tally", {
	version: 1,
	make: { atLeast: editor },
	state: { count: int(), goal: int() },
	methods: {
		/** Adds `by` to the count; answers the new count. */
		add: method(obj({ by: int({ min: 1, max: 1_000 }) }), int()),
		/** Sets the goal (0: none). */
		setGoal: method(obj({ goal: int({ min: 0, max: 1_000_000 }) })),
	},
	events: { counted: Counted },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["count", "goal", "counted"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "add"], atLeast: participant },
		// Adding more than one at a time: an Editor's where the tally is counted from (`here`: a project's Editors through
		// the project, though a tally from above gives them only Participant there). A flag `add` reads: no member.
		many: { label: messages.message("tickMany"), atLeast: editor, here: true },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setGoal"], atLeast: editor },
	},
	input: obj({ start: opt(int({ min: 0, max: 1_000_000 })) }),
});

/** The switches of the agents' tools over tallies, each its tool's last part (`acme__tally__tally__add`). */
export const TALLY_SWITCHES = ["read", "add", "make"] as const;

/**
 * The tally tools: the set a place's agents get the tools over tallies from, a switch per tool. Which tallies they may
 * read and count with them is each tally's Read and Count.
 */
export const TallyToolsKind = tallyPlugin.thing("tools", toolSwitches(TALLY_SWITCHES, "Tally tools"));

/** The add tool's installed name (`acme__tally__tally__add`): the big-count gate's key and the transcript card's. */
export const ADD_TOOL = agentTool(TallyKind.name, "add");

/** A tally's id. */
export type TallyId = IdOf<typeof TallyKind>;
export const TallyId = str<TallyId>();

/** The last count a person has seen on a tally, per person and tally: it only rises. */
export const SeenAt = tallyPlugin.mark("seen-at", int({ min: 0 }), 0, { rises: true });

/** A note about a tally in a transcript: who wrote it and its text (a changed shape is a new entry kind). */
export const TallyNote = tallyPlugin.entry<{ from: string; text: string }>("note");
