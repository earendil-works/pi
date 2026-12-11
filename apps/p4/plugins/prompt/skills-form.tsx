// The skills kind's page parts: its make form (`SkillsMake`, the shared `SwitchesMake`: the note and the two switches,
// starting from the skills thing it overrides when the sheet gives one, else both on; always ready) and its Settings
// part (`SkillsSettings`: the note and the switches, turned with Edit, each turn saved at once, unless the host shows
// the part read-only). Under the switches, at every place, the skills an agent there gets (`PlaceList`, as the
// AGENTS.md files' part): in a session its main conversation's agent, where it works now ("This session's agent
// gets:"); at a project or Global a new session's, where new sessions there start ("New sessions here get:"). As the
// server finds them there (`SkillsList`, held as the person: the machine rule decides), kept by the switches shown: one
// row per skill, its name, its description and its file's full path; then the skill files left out, each its path and
// why. One line instead for "Reading…", a machine that can't be reached, a reader the machine isn't given to, a session
// working nowhere, a nearer skills thing in effect, and none found. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLive,
	useMessages,
	useRefState,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { SkillsKind, type SkillsSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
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
export function SkillsSettings({ workspace, thing, ref, readOnly }: ThingSettingsProps<typeof SkillsKind>) {
	const action = useAction();
	const { t } = useMessages(messages);
	const switches = useSwitches(withTicks(ref, "read"));
	const edit = readOnly ? undefined : withTicks(ref, "edit");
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

/** The skills the server finds at the location, kept by the switches shown, and the files left out. */
function Skills({ workspace, machine, folder, switches, heading }: ListAt & { readonly switches: SkillsSwitches }) {
	const { t } = useMessages(messages);
	const held = useHeld(SkillsList, { workspace, machine, folder });
	const state = useRefState(held);
	const found = useWatch(useLive(held)?.skills);
	if (state?.kind === "failed" && state.cause.kind === "denied") return <Line line="denied" />;
	if (found === undefined || found.kind === "reading") return <Line line="reading" />;
	if (found.kind === "failed") return <Line line="failed" />;
	const skills = found.skills.filter((skill) => switches[skill.source]);
	const skipped = found.skipped.filter((file) => switches[file.source]);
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
								text={`${file.path}\n${file.reason.kind === "no-description" ? t("noDescription") : t("nameTaken", file.reason.by)}`}
								whole
							/>
						))}
					</RowList>
				</>
			)}
		</>
	);
}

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
