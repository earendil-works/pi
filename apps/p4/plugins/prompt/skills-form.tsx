// The skills kind's page parts: its make form (`SkillsMake`: the note and the two switches, starting from the skills
// thing it overrides when the sheet gives one, else both on; always ready) and its Settings part (`SkillsSettings`: the
// note and the switches, turned with Edit, each turn saved at once, unless the host shows the part read-only). Under the
// switches, at every place, the skills an agent there gets (`PlaceList`, as the AGENTS.md files' part): in a session its
// main conversation's agent, where it works now ("This session's agent gets:"); at a project or Global a new session's,
// where new sessions there start ("New sessions here get:"). As the server finds them there (`SkillsList`, held as the
// person: the machine rule decides), kept by the switches shown: one row per skill, its name, its description and its
// file's full path; then the skill files left out, each its path and why. One line instead for "Reading…", a machine
// that can't be reached, a reader the machine isn't given to, a session working nowhere, a nearer skills thing in
// effect, and none found. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import { type ThingId, withTicks } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	type ReadOf,
	RowList,
	RowNote,
	SwitchRow,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLive,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useRefState,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { SkillsKind, type SkillsSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";
import { SkillsList } from "./skills-list.ts";

/** What the make form hands over. */
type Props = MakeProps<SkillsSwitches>;

/** What a new skills thing starts with when it overrides none: both switches on. */
const ALL_ON: SkillsSwitches = { user: true, project: true };

/** The make form: the switches starting from the skills thing it overrides when given, else both on. */
export function SkillsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/** The make form starting from `thing`'s switches, as `useOverriddenStart` keeps them. */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(SkillsKind, props.workspace, thing, useSkillsSwitches, ALL_ON);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The two switches, as Read gives them; `undefined` until both are in. */
export function useSkillsSwitches(read: ReadOf<typeof SkillsKind> | undefined): SkillsSwitches | undefined {
	const user = useWatch(read?.user);
	const project = useWatch(read?.project);
	return user === undefined || project === undefined ? undefined : { user, project };
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ onState, start }: Props & { readonly start: SkillsSwitches }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(start);
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div data-skills-make="">
			<RowNote>{t("skillsNote")}</RowNote>
			<Switches onTurn={(name, on) => setShown({ ...shown, [name]: on })} values={shown} />
		</div>
	);
}

/**
 * The Settings part: the note and the switches, turned with Edit where the part isn't read-only, then the skills they
 * give at the place shown; nothing without Read.
 */
export function SkillsSettings({ workspace, thing, ref, readOnly }: ThingSettingsProps<typeof SkillsKind>) {
	const action = useAction();
	const { t } = useMessages(messages);
	const switches = useSkillsSwitches(withTicks(ref, "read"));
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	if (switches === undefined) return null;
	const set = edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-skills-note": "" }}>{t("skillsNote")}</RowNote>
			<Switches
				disabled={action.pending}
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

/** The switches: project skills first, as the agent's list has them. */
const SWITCHES = ["project", "user"] as const;

/** The two switch rows showing `values`; without `onTurn` they can't be turned. */
function Switches({
	values,
	onTurn,
	disabled = false,
}: {
	readonly values: SkillsSwitches;
	readonly onTurn: ((name: keyof SkillsSwitches, on: boolean) => void) | undefined;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<RowList>
			{SWITCHES.map((name) => (
				<SwitchRow
					checked={values[name]}
					data={{ "data-skills-switch": name }}
					disabled={disabled}
					key={name}
					label={t(name)}
					onChange={onTurn === undefined ? undefined : (on) => onTurn(name, on)}
				/>
			))}
		</RowList>
	);
}
