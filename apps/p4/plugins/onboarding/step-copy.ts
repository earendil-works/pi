// What the card says for each step, as the reference says it: its sentence (the card's heading; its Done words once
// its fact holds) and its caption under it (shown always, once done, or once the step's thing is placed in the box), the
// craft track's own where it has its own; and each step's icon, which its thing's hero and square wear, and the
// name the hero wears under it (a thing step's; the provider's flies in as its mark, none). Words a step's
// control reads from the Pi (a provider's name, the defaults' model) are the step view's.

import type { MessagesOf } from "@earendil-works/p4/v1";
import {
	AppsIcon,
	AutoAwesomeIcon,
	BuildIcon,
	ChatBubbleIcon,
	CodeIcon,
	ComputerIcon,
	DescriptionIcon,
	EditSquareIcon,
	FolderIcon,
	KeyIcon,
	LayersIcon,
	PersonAddIcon,
	PublicIcon,
	SettingsIcon,
	ShapesIcon,
	SmartToyIcon,
	TerminalIcon,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { messages } from "./messages.ts";
import type { StepState, TourStep, Track } from "./steps.ts";

/** A key of a text with no arguments. */
export type TextKey = {
	[K in keyof MessagesOf<typeof messages>]: MessagesOf<typeof messages>[K] extends string ? K : never;
}[keyof MessagesOf<typeof messages>];

/** When a caption shows under the sentence: always, once the step's fact holds, or once its thing is in the box. */
export type CaptionWhen = "always" | "done" | "placed";

/** A caption: its words and when they show. */
export type Caption = { readonly when: CaptionWhen; readonly text: TextKey };

/** One step's words in one track (see the file's head); a key left out has no words there. */
export type Words = {
	readonly sentence: TextKey;
	readonly done?: TextKey;
	readonly caption?: Caption;
};

/** One step's words (see the file's head): its icon, its words, and the craft track's where they differ. */
export type StepCopy = Words & {
	readonly Icon: ComponentType;
	readonly name?: TextKey;
	readonly craft?: Partial<Words>;
};

/** Every step's words, by step. */
export type StepCopyTable = { readonly [S in TourStep]: StepCopy };

/** Every step's words. */
export const STEP_COPY: StepCopyTable = {
	logo: { Icon: AutoAwesomeIcon, sentence: "thisIsYourPi" },
	things: { Icon: AppsIcon, sentence: "thingsText" },
	provider: {
		Icon: KeyIcon,
		sentence: "providerText",
		done: "providerAdded",
		caption: { when: "done", text: "addMoreLater" },
	},
	machine: {
		Icon: ComputerIcon,
		name: "machineName",
		sentence: "machineText",
		caption: { when: "placed", text: "machineMore" },
	},
	defaults: {
		Icon: SettingsIcon,
		name: "defaultsName",
		sentence: "defaultsText",
		done: "defaultsChosen",
		caption: { when: "done", text: "defaultsWhere" },
	},
	tools: {
		Icon: TerminalIcon,
		name: "toolsName",
		sentence: "toolsText",
		caption: { when: "placed", text: "toolsMore" },
	},
	agents: { Icon: DescriptionIcon, name: "agentsName", sentence: "agentsText" },
	skills: {
		Icon: BuildIcon,
		name: "skillsName",
		sentence: "skillsText",
		caption: { when: "placed", text: "skillsMore" },
	},
	places: { Icon: LayersIcon, sentence: "placesText" },
	session: {
		Icon: ChatBubbleIcon,
		sentence: "sessionText",
		caption: { when: "done", text: "sessionMore" },
		craft: { sentence: "sessionCraftText", caption: { when: "done", text: "sessionCraftMore" } },
	},
	agent: { Icon: SmartToyIcon, name: "agentName", sentence: "agentText" },
	make: { Icon: CodeIcon, sentence: "makeText", caption: { when: "done", text: "madeMore" } },
	share: { Icon: PersonAddIcon, sentence: "shareText", caption: { when: "always", text: "shareMore" } },
	anywhere: { Icon: PublicIcon, sentence: "anywhereText", caption: { when: "always", text: "anywhereMore" } },
	project: {
		Icon: FolderIcon,
		sentence: "projectText",
		done: "projectMadeText",
		caption: { when: "done", text: "projectMore" },
	},
	instructions: {
		Icon: EditSquareIcon,
		sentence: "instructionsText",
		done: "instructionsMadeText",
		caption: { when: "done", text: "instructionsMore" },
	},
	plugins: {
		Icon: ShapesIcon,
		sentence: "pluginsText",
		caption: { when: "always", text: "pluginsMore" },
		craft: { sentence: "pluginsCraftText", caption: { when: "always", text: "pluginsCraftMore" } },
	},
};

/** `step`'s words in `track`: the craft track's own where it has them, else the step's. */
function wordsOf(track: Track, step: TourStep): Words {
	const { craft, ...words } = STEP_COPY[step];
	return track === "craft" && craft !== undefined ? { ...words, ...craft } : words;
}

/** Where the card's words stand: the step, the track, the step's state and whether its thing is in the box. */
export type CardStanding = {
	readonly step: TourStep;
	readonly track: Track;
	readonly state: StepState;
	readonly placed: boolean;
};

/** The card's sentence: the step's Done words once its fact holds, else its own. */
export function sentenceOf({ step, track, state }: CardStanding): TextKey {
	const words = wordsOf(track, step);
	return state.kind === "done" && words.done !== undefined ? words.done : words.sentence;
}

/** The card's caption (`undefined`: none yet): the step's, once what it waits for came (see `CaptionWhen`). */
export function captionOf({ step, track, state, placed }: CardStanding): TextKey | undefined {
	const { caption } = wordsOf(track, step);
	if (caption === undefined) return undefined;
	switch (caption.when) {
		case "always":
			return caption.text;
		case "done":
			return state.kind === "done" ? caption.text : undefined;
		case "placed":
			return placed ? caption.text : undefined;
	}
}
