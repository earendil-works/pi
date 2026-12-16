// What the tour reads of the owner's real Pi: the names of Global's things a first start made (and the model provider
// the owner signed in to before the paths), and what came to the onboarding session and its project as the tour went:
// its agent, the widget it made, whether the coding tools are hidden there, the project's instructions. A name is
// `undefined` while there is none. Nothing here writes: the steps that make things do it in their own components.

import type { ThingId, ThingListRow, WorkspaceId } from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { WidgetKind } from "@earendil-works/p4/v1/html-widgets";
import { AgentsFilesKind, InstructionsKind, SkillsKind } from "@earendil-works/p4/v1/prompt";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { useThings, type WholeHold } from "@earendil-works/p4/v1/web";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";

/** The owner's things, by name, as the tour's box draws them. */
export type TourThings = {
	/** Whether a model works for a new session (`undefined`: not known yet): the model step lets the tour go on. */
	readonly models: boolean | undefined;
	readonly provider: string | undefined;
	readonly model: string | undefined;
	readonly machine: string | undefined;
	readonly tools: string | undefined;
	readonly agents: string | undefined;
	readonly skills: string | undefined;
	readonly agent: string | undefined;
	readonly widget: string | undefined;
	readonly instructions: string | undefined;
	/** Global's things whose settings the tour shows, by part (none: not there). */
	readonly settings: { readonly [part in "tools" | "agents" | "skills"]: ThingId | undefined };
	/** Global's coding tools as the session lists them: hidden there or not, and the row to hide (none: no tools). */
	readonly toolsInSession: ThingListRow | undefined;
};

/** The owner's things in Global (`pi`), in `session` and in its `project` (none yet: nothing of it). */
export function useTourThings({
	pi,
	session,
	project,
}: {
	readonly pi: WorkspaceId;
	readonly session: WorkspaceId;
	readonly project: WorkspaceId | undefined;
}): TourThings {
	// A provider is listed only once its models are in: Radius not signed in is none.
	const models = useSessionModels(pi, "new");
	const listed = models.kind === "ready" ? models.rows : undefined;
	const defaults = useNearestDefaults(pi);
	const toolsInSession = useThings(session, TOOLS);
	// Before there is a project, the session is asked: a hook is called the same way every render.
	const instructions = useThings(project ?? session, INSTRUCTIONS);
	const tools = useThings(pi, TOOLS);
	const agents = useThings(pi, AGENTS_FILES);
	const skills = useThings(pi, SKILLS);
	return {
		models: listed === undefined ? undefined : listed.length > 0,
		provider: summary({ names: listed?.map((each) => each.name) ?? [] }),
		model: defaults.kind === "ready" ? defaults.defaults?.model?.model : undefined,
		machine: summary({ names: namesOf({ hold: useThings(pi, MACHINES) }) }),
		tools: summary({ names: namesOf({ hold: tools }) }),
		agents: summary({ names: namesOf({ hold: agents }) }),
		skills: summary({ names: namesOf({ hold: skills }) }),
		agent: livingHere({ hold: useThings(session, AGENT) }).at(0),
		widget: livingHere({ hold: useThings(session, WIDGETS) }).at(-1),
		instructions: project === undefined ? undefined : livingHere({ hold: instructions }).at(0),
		settings: {
			tools: firstOf({ hold: tools }),
			agents: firstOf({ hold: agents }),
			skills: firstOf({ hold: skills }),
		},
		toolsInSession: toolsInSession.kind === "ready" ? toolsInSession.rows[0] : undefined,
	};
}

// The lists' filters, kept as constants: a hold compares its filter by identity.
const MACHINES = { kind: MachineV1 };
const TOOLS = { kind: CodingToolsKind };
const AGENTS_FILES = { kind: AgentsFilesKind };
const SKILLS = { kind: SkillsKind };
const AGENT = { kind: AgentKind };
const WIDGETS = { kind: WidgetKind };
const INSTRUCTIONS = { kind: InstructionsKind };

/** The names of the things a list shows (not hidden), none while it loads. */
function namesOf({ hold }: { readonly hold: WholeHold<ThingListRow> }): readonly string[] {
	return hold.kind === "ready" ? hold.rows.filter((row) => !row.hidden).map((row) => row.name) : [];
}

/** The first thing a list shows (not hidden), none while it loads. */
function firstOf({ hold }: { readonly hold: WholeHold<ThingListRow> }): ThingId | undefined {
	return hold.kind === "ready" ? hold.rows.find((row) => !row.hidden)?.thing : undefined;
}

/** The names of the things living in the listed workspace itself, none from above. */
function livingHere({ hold }: { readonly hold: WholeHold<ThingListRow> }): readonly string[] {
	return hold.kind === "ready" ? hold.rows.filter((row) => row.from === null).map((row) => row.name) : [];
}

/** The first name and how many more ("Claude +1"), as a block's label. */
function summary({ names }: { readonly names: readonly string[] }): string | undefined {
	const [first] = names;
	if (first === undefined) {
		return undefined;
	}
	return names.length === 1 ? first : `${first} +${names.length - 1}`;
}
