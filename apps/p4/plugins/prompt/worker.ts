// The prompt plugin on a session's worker: the harness parts of its two kinds. The AGENTS.md files kind's: the nearest
// one the agent holds gives the `project_context` section, AGENTS.md files by its switches (`project-context.ts`) as
// the worker's loads keep them per location (`loads.ts`: watched, read again after a change), following where the
// conversations work (the open harness's `locations`, across a reload of the harness); the server's machine is read
// through an environment of its own, this worker running there.
// The instructions kind's: the instructions things the agent holds (held means Read, for people and agents alike) give
// one prompt section: a heading line, then each thing's text, tagged with the thing's id and name, in held order
// (nearest last). The section reads the things' references at each request, so a text changed with Edit, or a thing
// renamed, reaches the next request without the part being called again; a thing with an empty text is left out, and
// with none left there is no section. A thing that goes away (deleted, moved out of reach, the agents taken out by a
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
import { projectContextSection } from "./project-context.ts";

export default defineFacet((host, self) => {
	// The facet's loads (a reload's facet has its own): the part reads them, an object of their own follows the open
	// harness for them (a registry is read from an object's `self`).
	// Reads only files by their full paths: its working folder is never used.
	const loads = new AgentsLoads(new NodeExecutionEnv({ cwd: "/" }));
	thingHarness(self, AgentsFilesKind, (things) => {
		// An `override` kind: the nearest held applies (held nearest last), the ones above it don't.
		const nearest = things.at(-1);
		return nearest === undefined ? {} : { prompt: projectContextSection(nearest, loads) };
	});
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
	thingHarness(self, InstructionsKind, (things) =>
		things.length === 0 ? {} : { prompt: instructionsSection(things) },
	);
});

/** What the agent reads before the texts. */
const PREFACE = "Project specific instructions:";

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
			return texts.length === 0 ? undefined : [PREFACE, ...texts].join("\n\n");
		},
	};
}

/** `value` as an XML attribute's text: a thing's name is people's, so its quotes and markup are escaped. */
function attribute(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
