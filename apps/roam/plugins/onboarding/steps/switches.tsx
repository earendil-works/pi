// The coding tools, AGENTS.md files and skills steps' controls, the reference's compact rows: Global's thing of each kind
// (the one a first start made) as a few switches with a one-line note each, every flip written at once as the reference
// wrote it (coding tools' `switchTool`, the others' `set` of the one switch). The shell draws them once the step's
// thing is placed in the box.

import { AgentsFilesKind, SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import { CODING_TOOLS, type CodingTool, CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { ErrorLine, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import { NotShown, useGlobalThing } from "./global-thing.tsx";

/** What the coding tools' rows read: which tools are switched off. */
const TOOLS = ["disabled"] as const;

/** Each tool's label and note. */
const TOOL_WORDS = {
	read: { label: "toolRead", note: "toolReadNote" },
	write: { label: "toolWrite", note: "toolWriteNote" },
	edit: { label: "toolEdit", note: "toolEditNote" },
	bash: { label: "toolBash", note: "toolBashNote" },
} as const satisfies { readonly [T in CodingTool]: { readonly label: string; readonly note: string } };

/** The coding tools step's control: a switch per tool (Read, Write, Edit, Bash), each with what it lets agents do. */
export function ToolsStep({ pi }: StepProps) {
	const { t } = useMessages(messages);
	const hold = useGlobalThing(pi, CodingToolsKind, TOOLS);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return <NotShown hold={hold} />;
	const switchTool = hold.held.can.edit?.switchTool;
	const { disabled } = hold.held.data;
	return (
		<Rows error={action.error} name="tools">
			{CODING_TOOLS.map((tool) => (
				<SwitchRow
					checked={!disabled.includes(tool)}
					data={{ "data-tour-switch": tool }}
					description={t(TOOL_WORDS[tool].note)}
					key={tool}
					label={t(TOOL_WORDS[tool].label)}
					// Each flip counts: one while another is out goes too.
					onChange={
						switchTool === undefined
							? undefined
							: (on) => void action.overlap((ctx) => switchTool({ tool, on }, ctx))
					}
				/>
			))}
		</Rows>
	);
}

/** What the AGENTS.md files' rows read: their three switches. */
const FILES = ["serverGlobal", "machineGlobal", "workingFolder"] as const;

/** Each AGENTS.md switch's label and note. */
const FILE_WORDS = {
	serverGlobal: { label: "agentsServerGlobal", note: "agentsServerGlobalNote" },
	machineGlobal: { label: "agentsMachineGlobal", note: "agentsMachineGlobalNote" },
	workingFolder: { label: "agentsWorkingFolder", note: "agentsWorkingFolderNote" },
} as const;

/** The AGENTS.md files step's control: which AGENTS.md files Pi reads. */
export function AgentsStep({ pi }: StepProps) {
	const { t } = useMessages(messages);
	const hold = useGlobalThing(pi, AgentsFilesKind, FILES);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return <NotShown hold={hold} />;
	const set = hold.held.can.edit?.set;
	const { data } = hold.held;
	return (
		<Rows error={action.error} name="agents">
			{FILES.map((name) => (
				<SwitchRow
					checked={data[name]}
					data={{ "data-tour-switch": name }}
					description={t(FILE_WORDS[name].note)}
					key={name}
					label={t(FILE_WORDS[name].label)}
					onChange={set === undefined ? undefined : (on) => void action.overlap((ctx) => set({ [name]: on }, ctx))}
				/>
			))}
		</Rows>
	);
}

/** What the skills' rows read: their two switches. */
const SKILLS = ["user", "project"] as const;

/** Each skills switch's label and note. */
const SKILL_WORDS = {
	user: { label: "skillsUser", note: "skillsUserNote" },
	project: { label: "skillsProject", note: "skillsProjectNote" },
} as const;

/** The skills step's control: where Pi looks for skills. */
export function SkillsStep({ pi }: StepProps) {
	const { t } = useMessages(messages);
	const hold = useGlobalThing(pi, SkillsKind, SKILLS);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return <NotShown hold={hold} />;
	const set = hold.held.can.edit?.set;
	const { data } = hold.held;
	return (
		<Rows error={action.error} name="skills">
			{SKILLS.map((name) => (
				<SwitchRow
					checked={data[name]}
					data={{ "data-tour-switch": name }}
					description={t(SKILL_WORDS[name].note)}
					key={name}
					label={t(SKILL_WORDS[name].label)}
					onChange={set === undefined ? undefined : (on) => void action.overlap((ctx) => set({ [name]: on }, ctx))}
				/>
			))}
		</Rows>
	);
}

/** A step's rows and the last refusal's words under them. */
function Rows({
	name,
	error,
	children,
}: {
	readonly name: string;
	readonly error: string | undefined;
	readonly children: ReactNode;
}) {
	return (
		<>
			<RowList data={{ "data-tour-rows": name }}>{children}</RowList>
			<ErrorLine text={error} />
		</>
	);
}
