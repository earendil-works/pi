// The skills kind's page parts: its make form (`SkillsMake`, the shared `SwitchesMake`: the note and the two switches,
// starting from the skills thing it overrides when the sheet gives one, else both on; always ready) and its Settings
// part (`SkillsSettings`: the note and the switches, turned with Edit, each turn saved at once, unless the host shows
// the part read-only). Under the switches, at every place, the skills an agent there gets (`PlaceList`, as the
// AGENTS.md files' part): in a session its main conversation's agent, where it works now ("This session's agent
// gets:"); at a project or Global a new session's, where new sessions there start ("New sessions here get:"). As the
// server finds them there (`SkillsList`, held as the person: the machine rule decides), offered by the switches shown
// (`offered.ts`): one row per skill, its name, its description and its file's full path; then the skill files left
// out, each its path and why (no description, or its name taken by a skill before it). One line instead for
// "Reading…", a machine that can't be reached, a reader the machine isn't given to, a session working nowhere, a nearer
// skills thing in effect, and none found. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { SkillsKind, type SkillsSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { offered } from "./offered.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";
import { SkillsList } from "./skills-list.ts";
import { type SwitchesLook, SwitchesMake, SwitchRows, useSwitches } from "./switches-form.tsx";

/** The skills' texts and data attributes in the shared switch parts. */
const LOOK: SwitchesLook = { prefix: "skills", note: "skillsNote", labels: { user: "user", project: "project" } };

/** The make form (`SwitchesMake`). */
export function SkillsMake(props: MakeProps<SkillsSwitches>) {
	return <SwitchesMake {...props} kind={SkillsKind} look={LOOK} />;
}

/**
 * The Settings part: the note and the switches, turned with Edit where the part isn't read-only, then the skills they
 * give at the place shown; nothing without Read.
 */
export function SkillsSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof SkillsKind>) {
	const action = useAction(held);
	const { t } = useMessages(messages);
	const switches = useSwitches(held.can.read);
	const edit = readOnly ? undefined : held.can.edit;
	if (switches === undefined) return null;
	const set = edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-skills-note": "" }}>{t("skillsNote")}</RowNote>
			<SwitchRows
				disabled={action.pending}
				look={LOOK}
				onTurn={set === undefined ? undefined : (name, on) => action.run((ctx) => set({ [name]: on }, ctx))}
				values={switches}
			/>
			<ErrorLine text={action.error} />
			<PlaceList
				kind={SkillsKind}
				Line={Line}
				list={(at) => <Skills {...at} switches={switches} />}
				thing={thing}
				workspace={workspace}
			/>
		</Stack>
	);
}

/** The skills the switches shown offer at the location, and the files left out. */
function Skills({ workspace, machine, folder, switches, heading }: ListAt & { readonly switches: SkillsSwitches }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SkillsList, { workspace, machine, folder }, FOUND);
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	const found = hold.kind === "ready" ? hold.held.data.skills : undefined;
	if (found === undefined || found.kind === "reading") return <Line line="reading" />;
	if (found.kind === "failed") return <Line line="failed" />;
	const { offered: skills, taken } = offered(found.skills, switches);
	const skipped = [
		...found.skipped
			.filter((file) => switches[file.source])
			.map((file) => ({ path: file.path, why: t("noDescription") })),
		...taken.map((file) => ({ path: file.path, why: t("nameTaken", file.by) })),
	];
	return (
		<>
			{skills.length === 0 ? (
				<Line line="none" />
			) : (
				<>
					<RowNote data={{ "data-skills-heading": "" }}>{t(HEADINGS[heading])}</RowNote>
					<RowList>
						{skills.map((skill) => (
							<TextRow
								data={{ "data-skills-skill": skill.name }}
								empty=""
								key={skill.path}
								text={`${skill.name}\n${skill.description}\n${skill.path}`}
								whole
							/>
						))}
					</RowList>
				</>
			)}
			{skipped.length === 0 ? null : (
				<>
					<RowNote data={{ "data-skills-skipped-heading": "" }}>{t("skillsSkipped")}</RowNote>
					<RowList>
						{skipped.map((file) => (
							<TextRow
								data={{ "data-skills-skipped": file.path }}
								empty=""
								key={file.path}
								text={`${file.path}\n${file.why}`}
								whole
							/>
						))}
					</RowList>
				</>
			)}
		</>
	);
}

/** What `Skills` reads of the list: what was found. */
const FOUND = ["skills"] as const;

/** Each heading's text. */
const HEADINGS = { session: "skillsSession", new: "skillsNew" } as const;

/** Each one-line state's text. */
const LINES = {
	reading: "skillsReading",
	failed: "skillsFailed",
	other: "skillsOther",
	none: "skillsNone",
	denied: "skillsDenied",
	nowhere: "skillsNowhere",
} as const;

/** One line under the switches instead of the skills. */
function Line({ line }: { readonly line: PlaceLine | "failed" | "none" }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-skills-state": line }}>{t(LINES[line])}</RowNote>;
}
