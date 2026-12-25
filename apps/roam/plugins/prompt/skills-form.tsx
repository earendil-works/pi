// The skills kind's page parts: its make form (`SkillsMake`) and its Settings part (`SkillsSettings`).
// The skills listed under the switches are held as the person: the machine rule decides. One column, desktop and phone
// alike.

import { Stack } from "@earendil-works/elanor-react";
import type { InputOf } from "@earendil-works/pi-roam/v1";
import {
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	TextRow,
	type ThingSettingsProps,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { ManageSetting } from "@earendil-works/pi-roam/v1/web/harness";
import { memo } from "react";
import { SkillsKind, type SkillsSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { offered } from "./offered.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";
import { isMentionable } from "./skill-mention.ts";
import { type SkillSource, SkillsList } from "./skills-list.ts";
import { type SWITCHES, type SwitchesLook, SwitchesMake, SwitchRows } from "./switches-form.tsx";

/** The skills' texts and data attributes in the shared switch parts. */
const LOOK: SwitchesLook = { prefix: "skills", note: "skillsNote", labels: { user: "user", project: "project" } };

/** The make form (`SwitchesMake`). */
export function SkillsMake(props: MakeProps<InputOf<typeof SkillsKind>>) {
	return <SwitchesMake {...props} kind={SkillsKind} look={LOOK} />;
}

/**
 * The Settings part: the note and the switches, turned with Edit where the part isn't read-only, then the skills they
 * give at the place shown; nothing without Read.
 */
export function SkillsSettings({
	workspace,
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof SkillsKind, typeof SWITCHES>) {
	const { t } = useMessages(messages);
	const switches = held.data;
	const set = readOnly ? undefined : held.can.edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-skills-note": "" }}>{t("skillsNote")}</RowNote>
			<SwitchRows held={held} look={LOOK} set={set} values={switches} />
			<ManageSetting held={held} readOnly={readOnly} />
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

/**
 * The skills the switches shown offer at the location, and the files left out. Memoized, as its rows by their fields:
 * the Settings part's own changes (a call pending, its refusal) draw none of it again, and a new list (new objects with
 * every change) draws only the rows that changed.
 */
const Skills = memo(function Skills({
	workspace,
	machine,
	folder,
	switches,
	heading,
}: ListAt & { readonly switches: SkillsSwitches }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SkillsList, { workspace, machine, folder }, LOOKED);
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	if (hold.kind === "loading") return <Line line="reading" />;
	const { looked } = hold.held.data;
	if (looked.kind !== "found") return <Line line={looked.kind} />;
	const { offered: kept, taken } = offered(looked.skills, switches);
	// A name a mention can't take is no skill a person can name: left out, saying why.
	const skills = kept.filter(({ name }) => isMentionable(name));
	const skipped = [
		...kept
			.filter(({ name }) => !isMentionable(name))
			.map(({ path, source }) => ({ path, source, why: t("skillNameUnusable") })),
		...looked.skipped
			.filter((file) => switches[file.source])
			.map(({ path, source }) => ({ path, source, why: t("noDescription") })),
		...taken.map(({ path, source, by }) => ({ path, source, why: t("nameTaken", by) })),
	];
	return (
		<>
			{skills.length === 0 ? (
				<Line line="none" />
			) : (
				<>
					<RowHeading>
						<span data-skills-heading="">{t(HEADINGS[heading])}</span>
					</RowHeading>
					<RowList>
						{skills.map(({ name, description, path, source, disableModelInvocation }) => (
							<SkillRow
								description={description}
								key={path}
								mentionOnly={disableModelInvocation}
								name={name}
								path={path}
								source={source}
							/>
						))}
					</RowList>
				</>
			)}
			{skipped.length === 0 ? null : (
				<>
					<RowHeading>
						<span data-skills-skipped-heading="">{t("skillsSkipped")}</span>
					</RowHeading>
					<RowList>
						{skipped.map(({ path, source, why }) => (
							<SkippedRow key={path} path={path} source={source} why={why} />
						))}
					</RowList>
				</>
			)}
		</>
	);
});

/**
 * A skill's row, one line each: its mention and source, its description, its file, and for one the agent gets only when mentioned
 * (`mentionOnly`: left out of its list of skills) that it does.
 */
const SkillRow = memo(function SkillRow({
	name,
	description,
	path,
	source,
	mentionOnly,
}: {
	readonly name: string;
	readonly description: string;
	readonly path: string;
	readonly source: SkillSource;
	readonly mentionOnly: boolean;
}) {
	const { t } = useMessages(messages);
	const title = `@${name} · ${t(LOOK.labels[source])}`;
	const lines = mentionOnly ? [title, description, t("skillMentionOnly"), path] : [title, description, path];
	return (
		<TextRow
			data={{ "data-skills-skill": name, "data-skills-mention-only": mentionOnly ? "" : undefined }}
			empty=""
			text={lines.join("\n")}
			whole
		/>
	);
});

/** A skill file left out: its source, path and reason. */
const SkippedRow = memo(function SkippedRow({
	path,
	source,
	why,
}: {
	readonly path: string;
	readonly source: SkillSource;
	readonly why: string;
}) {
	const { t } = useMessages(messages);
	return (
		<TextRow
			data={{ "data-skills-skipped": path }}
			empty=""
			text={`${t(LOOK.labels[source])} · ${path}\n${why}`}
			whole
		/>
	);
});

/** What `Skills` reads of the list: its look. */
const LOOKED = ["looked"] as const;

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
function Line({ line }: { readonly line: PlaceLine }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-skills-state": line }}>{t(LINES[line])}</RowNote>;
}
