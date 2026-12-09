// The prompt plugin on a session's worker: the harness parts of its two kinds. The AGENTS.md files kind's: the nearest
// one the agent holds gives the `project_context_<n>` sections, one per AGENTS.md file by its switches
// (`project-context.ts`), as the worker's loads keep them per location (`loads.ts`: watched, read again after a change), following where the
// conversations work (the open harness's `locations`, across a reload of the harness); the server's machine is read
// through an environment of its own, this worker running there.
// The instructions kind's: the instructions things the agent holds (held means Read, for people and agents alike) give
// one prompt section: a heading line, then each thing's text, tagged with the thing's id and name, in held order
// (nearest last). The section reads the things' references at each request, so a text changed with Edit, or a thing
// renamed, reaches the next request without the part being called again; a thing with an empty text is left out, and
// with none left (none held too) the section says so in one line: it stays, as a section coming back out of order
// makes Durable re-send the whole prompt. A thing that goes away (deleted, moved out of reach, the agents taken out by a
// None row or a hide) keeps its last text here until the harness gives the part again without it (a reference keeps
// its last state, plugins.md §7).

import { contribute, defineFacet, untilAborted, withTicks } from "@earendil-works/p4/v1";
import {
	type HeldThing,
	NodeExecutionEnv,
	type OpenHarness,
	type PromptSection,
	SessionHarness,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import { AgentsFilesKind, InstructionsKind } from "./contract.ts";
import { AgentsLoads } from "./loads.ts";
import { promptPlugin } from "./plugin.ts";
import { projectContextSections } from "./project-context.ts";

export default defineFacet((host, self) => {
	// The facet's loads (a reload's facet has its own): the part reads them, an object of their own follows the open
	// harness for them (a registry is read from an object's `self`).
	// Reads only files by their full paths: its working folder is never used.
	const loads = new AgentsLoads(new NodeExecutionEnv({ cwd: "/" }));
	thingHarness(self, AgentsFilesKind, (things) => ({
		// An `override` kind: the nearest held applies (held nearest last), the ones above it don't; none held, the
		// sections stay with their "none" text (a section coming back out of order re-sends the whole prompt).
		prompt: projectContextSections(things.at(-1), loads, loads.count),
		// One more section once a place has more files than any before.
		again: (refresh) => loads.onGrow(refresh),
		// Ready once the places' files are counted: the first request has every section.
		ready: (context) => loads.ready(context),
	}));
	contribute(host, promptPlugin.id("agents-files"), (part) => {
		const harnesses = part.registry(SessionHarness);
		part.onLive(async (ctx) => {
			let stop: (() => Promise<unknown>) | undefined;
			// Each harness the worker opens (a reload's new one): its locations followed, the earlier one's let go.
			const follow = async (open: OpenHarness | undefined) => {
				await stop?.();
				stop = undefined;
				loads.attach(open);
				if (open === undefined) return loads.sync({});
				const watch = await open.locations.watch(ctx);
				stop = () => watch.stop();
				loads.sync(watch.value);
				watch.start(async (call) => {
					if (call.kind === "value") loads.sync(call.value);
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
			}
		});
	});
	// Present with none held too: the first instructions thing made patches the section instead of re-sending the
	// whole prompt (a section coming in out of order does).
	thingHarness(self, InstructionsKind, (things) => ({ prompt: instructionsSection(things) }));
});

/** What the agent reads before the texts. */
const PREFACE = "Project specific instructions:";

/** The section's text with no instructions: one line, so the section stays. */
const NO_INSTRUCTIONS = "No project specific instructions here.";

/** The section of `things`: every non-empty text, tagged with its thing's id and name. */
function instructionsSection(things: readonly HeldThing<typeof InstructionsKind>[]): PromptSection {
	return {
		key: "workspace_instructions",
		render: () => {
			const texts = things.flatMap(({ thing, ref }) => {
				const text = withTicks(ref, "read")?.text.value;
				if (text === undefined || text === "") return [];
				// The text goes in as written: its authors hold Edit (people at Editor, a setup agent at Admin), trusted not to
				// close the tag in it.
				return [`<instructions id="${thing}" name="${attribute(ref.name.value)}">\n${text}\n</instructions>`];
			});
			return texts.length === 0 ? NO_INSTRUCTIONS : [PREFACE, ...texts].join("\n\n");
		},
	};
}

/** `value` as an XML attribute's text: a thing's name is people's, so its quotes and markup are escaped. */
function attribute(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
