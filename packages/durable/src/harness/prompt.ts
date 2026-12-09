import type { Context } from "@earendil-works/chord/context";
import type { Message, SystemMessage, Tool } from "@earendil-works/pi-ai";
import {
	getCurrentTools,
	getToolStateChanges,
	type ToolStateChanges,
	toToolDeclaration,
} from "@earendil-works/pi-ai/utils/transcript";
import { SystemEntry } from "../entries.ts";
import type { ContextEdit, TypedEntryDraft } from "../types.ts";
import type { ContextView, PromptInput, PromptSection, ToolRegistration } from "./types.ts";

/** Sections in effect after replaying system messages in order: set in place, `null` deletes, re-adding appends. */
export function replaySections(messages: readonly Message[]): Map<string, string> {
	const shown = new Map<string, string>();
	for (const message of messages) {
		if (message.role !== "system" || message.sections === undefined) continue;
		for (const [key, value] of Object.entries(message.sections)) {
			if (value === null) shown.delete(key);
			else shown.set(key, value);
		}
	}
	return shown;
}

/**
 * Render the agent's sections in order. `undefined` omits a section; tagged text is wrapped as `<key>\n...\n</key>`. A
 * section that throws keeps its shown text, if any, and is reported; errors after `context` is aborted propagate.
 */
export async function renderSections<Tool extends ToolRegistration>(
	sections: readonly PromptSection<Tool>[],
	input: PromptInput<Tool>,
	shown: ReadonlyMap<string, string>,
	report: (error: unknown, section: PromptSection<Tool>) => void,
	context: Context,
): Promise<Map<string, string>> {
	const desired = new Map<string, string>();
	for (const section of sections) {
		let text: string | undefined;
		try {
			text = await section.render(input, context);
		} catch (error) {
			if (context.abortSignal?.aborted) throw error;
			report(error, section);
			const kept = shown.get(section.key);
			if (kept !== undefined) desired.set(section.key, kept);
			continue;
		}
		if (text === undefined) continue;
		desired.set(section.key, section.tag === false ? text : `<${section.key}>\n${text}\n</${section.key}>`);
	}
	return desired;
}

type SystemDraft = TypedEntryDraft<never>;

/**
 * Plan the `pi.system` entry that makes the replayed sections and tools of `view` equal `desired` and `tools` in values;
 * `undefined` when nothing needs appending.
 *
 * - A head marker with no later `pi.system` entry in context: a complete baseline in the desired order that omits every
 *   retained earlier `pi.system` entry, written even when it restates the replayed values.
 * - Otherwise the minimal section patch (changed values, new sections, `null` removals) with the minimal tool changes
 *   (pi-ai's `getToolStateChanges`, as the coding agent declares them: new and changed declarations added, gone and
 *   changed ones removed). A section keeps the place the model has it in, also when its value changes; a new one or one
 *   that comes back appends. A tool keeps its place unless its declaration changed: new and changed ones append. So
 *   the shown order may differ from the desired one until the next baseline (restating everything to restore the order
 *   would re-send the whole prompt or tool set for no change in meaning).
 */
export function planSystemEntry(
	view: ContextView,
	desired: ReadonlyMap<string, string>,
	tools: readonly Tool[],
	timestamp: number,
): SystemDraft | undefined {
	const head = view.head;
	if (head !== undefined && !view.entries.some((entry) => SystemEntry.is(entry) && entry.id > head.id)) {
		const edits: ContextEdit[] = view.entries
			.filter((entry) => SystemEntry.is(entry))
			.map((entry) => ({ target: entry.id, action: "omit" }));
		const baseline = systemEntry(
			Object.fromEntries(desired),
			{ toolsRemoved: [], toolsAdded: tools.map(toToolDeclaration) },
			timestamp,
		);
		return edits.length === 0 ? baseline : { ...baseline, edits };
	}
	const sections = planSections(replaySections(view.messages), desired);
	const changes = getToolStateChanges(getCurrentTools(view.messages), tools);
	const toolsChanged = changes.toolsRemoved.length > 0 || changes.toolsAdded.length > 0;
	return sections === undefined && !toolsChanged ? undefined : systemEntry(sections, changes, timestamp);
}

/**
 * The minimal section patch from `shown` to `desired`: each changed or new value, `null` for each section gone;
 * `undefined` when the values are equal. Order is not compared (see `planSystemEntry`).
 */
function planSections(
	shown: ReadonlyMap<string, string>,
	desired: ReadonlyMap<string, string>,
): Record<string, string | null> | undefined {
	const patch: Record<string, string | null> = {};
	for (const [key, value] of shown) {
		const next = desired.get(key);
		if (next !== value) patch[key] = next ?? null;
	}
	for (const [key, value] of desired) if (!shown.has(key)) patch[key] = value;
	return Object.keys(patch).length === 0 ? undefined : patch;
}

function systemEntry(
	sections: Record<string, string | null> | undefined,
	tools: ToolStateChanges,
	timestamp: number,
): SystemDraft {
	const message: SystemMessage = {
		role: "system",
		content: "",
		...(sections === undefined ? {} : { sections }),
		...(tools.toolsRemoved.length === 0 ? {} : { toolsRemoved: tools.toolsRemoved }),
		...(tools.toolsAdded.length === 0 ? {} : { toolsAdded: tools.toolsAdded }),
		timestamp,
	};
	return { model: [message] };
}
