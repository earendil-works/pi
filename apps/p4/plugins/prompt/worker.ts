// The prompt plugin on a session's worker: the harness parts of its four kinds, the first three in the order their
// sections reach the prompt (AGENTS.md files, instructions, skills), the skill mention's expansion, and the prompt
// templates filled in at a send (`template-fill.ts`). The AGENTS.md files kind's: the
// nearest one the agent holds gives the `project_context` heading section and one section per AGENTS.md file, keyed by
// its path (on another machine, by its name and path), by its switches (`project-context.ts`), as the worker's loads
// keep them per location (`loads.ts`: watched, read again after a change); the server's machine is read through an
// environment of its own, this worker running there. The instructions kind's: the instructions things the agent holds
// (held means Read, for people and agents alike; one hidden at a place on the way is never held there) give one prompt
// section: a heading line, then each thing's text, tagged with the thing's id and name, the farthest place's first and
// each place's by name (`compareNames`). The section reads the things' references at each request, so a text changed
// with Edit, or a thing renamed (reordered among its place's), reaches the next request without the part being called
// again; a thing with an empty text is left out, and with none left (none held too) the section is left out, as pi
// sends nothing without instructions. A thing that goes away (deleted, moved out of reach, the agents taken out by a
// None row or a hide) keeps its last text here until the harness gives the part again without it (a reference keeps
// its last state, plugins.md §7). The skills kind's: the nearest one the agent holds gives the `skills` section
// (`skills-section.ts`) from the skills lists the worker holds per location (`skills-held.ts`: the server finds them),
// held in the part's effect context, ready once each had its first look; a skill mention's expansion reads the nearest
// one from the holding at the send (`skill-expansion.ts`). The prompt templates kind's: an empty part, so that the
// agents hold its things (no section: only a person uses a template); a send starting with `/` reads the nearest one
// from the holding and holds the list it needs for that send only. The loads and the skills lists follow
// where the conversations work (the open harness's `locations`, across a reload of the harness) through one object of
// the facet's.

import { compareNames, contribute, defineFacet, untilAborted, withTicks } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { NodeExecutionEnv, type PromptSection } from "@earendil-works/p4/v1/worker";
import {
	type HeldThing,
	HeldThings,
	type OpenHarness,
	SessionHarness,
	thingHarness,
} from "@earendil-works/p4/v1/worker/harness";
import { SlashRewrites } from "@earendil-works/p4/v1/worker/mentions";
import { AgentsFilesKind, InstructionsKind, SkillsKind, TemplatesKind } from "./contract.ts";
import { AgentsLoads } from "./loads.ts";
import { promptPlugin } from "./plugin.ts";
import { projectContextSections } from "./project-context.ts";
import { skillMentionWorker } from "./skill-expansion.ts";
import { SkillsHeld } from "./skills-held.ts";
import { skillsSection } from "./skills-section.ts";
import { templateRewrite } from "./template-fill.ts";

export default defineFacet((host, self) => {
	// The facet's loads (a reload's facet has its own): the part reads them, an object of their own follows the open
	// harness for them (a registry is read from an object's `self`).
	// Reads only files by their full paths: its working folder is never used.
	const loads = new AgentsLoads(new NodeExecutionEnv({ cwd: "/" }));
	const skills = new SkillsHeld();
	thingHarness(self, AgentsFilesKind, (things) => ({
		// An `override` kind: the nearest held applies (held nearest last), the ones above it don't; none held, no
		// section renders.
		prompt: projectContextSections(things.at(-1), loads, loads.keys),
		// A section more or less once the files the loads know change.
		again: (refresh) => loads.onKeys(refresh),
		// Ready once the places' files are read: the first request has a section for each of its files.
		ready: (context) => loads.ready(context),
	}));
	thingHarness(self, InstructionsKind, (things) => ({ prompt: [instructionsSection(things)] }));
	thingHarness(self, SkillsKind, (things, objects) => ({
		// An `override` kind: the nearest held applies; none held, no section renders.
		prompt: [skillsSection(things.at(-1), skills)],
		effect: async (_h, context) => skills.hold(objects, context),
		// Ready once the places' lists had their first look: the first request lists its skills.
		ready: (context) => skills.ready(context),
	}));
	thingHarness(self, TemplatesKind, () => ({}));
	// The skill mention's expansion and the template rewrite read the switches from the holding: a registry is read
	// from an object's `self`.
	contribute(host, promptPlugin.id("at-send"), (part) => {
		const holding = part.registry(HeldThings);
		skillMentionWorker(part, skills, holding);
		part.contribute(SlashRewrites, templateRewrite(holding));
	});
	/** Both followers of the conversations' locations take `locations`. */
	const sync = (locations: Readonly<Record<ConversationKey, Location>>) => {
		loads.sync(locations);
		skills.sync(locations);
	};
	contribute(host, promptPlugin.id("locations"), (part) => {
		const harnesses = part.registry(SessionHarness);
		// The machines the agents hold name the files read on them (a machine's thing is held to work on it).
		loads.attachHolding(part.registry(HeldThings));
		part.onLive(async (ctx) => {
			let stop: (() => Promise<unknown>) | undefined;
			// Each harness the worker opens (a reload's new one): its locations followed, the earlier one's let go.
			const follow = async (open: OpenHarness | undefined) => {
				await stop?.();
				stop = undefined;
				loads.attach(open);
				skills.attach(open);
				if (open === undefined) return sync({});
				const watch = await open.locations.watch(ctx);
				stop = () => watch.stop();
				sync(watch.value);
				watch.start(async (call) => {
					if (call.kind === "value") sync(call.value);
				});
			};
			const opened = await harnesses.watch(ctx);
			try {
				opened.start(async () => follow(harnesses.value));
				await follow(harnesses.value);
				await untilAborted(ctx);
			} finally {
				await opened.stop();
				await stop?.();
				await loads.close();
				skills.attach(undefined);
			}
		});
	});
});

/** What the agent reads before the texts. */
const PREFACE = "Project specific instructions:";

/**
 * The section of `things` (held nearest last): every non-empty text, tagged with its thing's id and name, the farthest
 * place's first, each place's by name; none, left out.
 */
function instructionsSection(things: readonly HeldThing<typeof InstructionsKind>[]): PromptSection {
	return {
		key: "workspace_instructions",
		render: () => {
			// Names read at each request: a rename since the last one reorders its place's texts.
			const named = things.map((held) => ({ held, thing: held.thing, name: held.ref.name.value }));
			named.sort((a, b) => b.held.depth - a.held.depth || compareNames(a, b));
			const texts = named.flatMap(({ held: { thing, ref }, name }) => {
				const text = withTicks(ref, "read")?.text.value;
				if (text === undefined || text === "") return [];
				// The text goes in as written: its authors hold Edit (people at Editor, a setup agent at Admin), trusted not to
				// close the tag in it.
				return [`<instructions id="${thing}" name="${attribute(name)}">\n${text}\n</instructions>`];
			});
			return texts.length === 0 ? undefined : [PREFACE, ...texts].join("\n\n");
		},
	};
}

/** `value` as an XML attribute's text: a thing's name is people's, so its quotes and markup are escaped. */
function attribute(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
