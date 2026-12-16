// The skills kind's page parts: its make form (`SkillsMake`) and its Settings part (`SkillsSettings`).
// The skills listed under the switches are held as the person: the machine rule decides. One column, desktop and phone
// alike.

import { Stack } from "@earendil-works/elanor-react";
import { lastName, parentPath } from "@earendil-works/p4/v1";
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
import { type ComponentProps, memo, useState } from "react";
import { SkillsKind, type SkillsSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { offered } from "./offered.ts";
import { type ListAt, type PlaceLine, PlaceList, useFromHome } from "./place-location.tsx";
import { isMentionable } from "./skill-mention.ts";
import { SkillsList } from "./skills-list.ts";
import { type SWITCHES, type SwitchesLook, SwitchesMake, SwitchRows } from "./switches-form.tsx";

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
export function SkillsSettings({
	workspace,
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof SkillsKind, typeof SWITCHES>) {
	const action = useAction(held);
	const { t } = useMessages(messages);
	const switches = held.data;
	const edit = readOnly ? undefined : held.can.edit;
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
	const hold = useHeld(SkillsList, { workspace, machine, folder }, FOUND);
	const shown = useFromHome(workspace, machine);
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	if (hold.kind === "loading") return <Line line="reading" />;
	const { status, skills: listed, skipped: left } = hold.held.data;
	if (status === "reading") return <Line line="reading" />;
	if (status === "failed") return <Line line="failed" />;
	const { offered: kept, taken } = offered(listed.rows, switches);
	// A name a mention can't take is no skill a person can name: left out, saying why.
	const skills = kept.filter(({ name }) => isMentionable(name));
	const skipped = [
		...kept.filter(({ name }) => !isMentionable(name)).map(({ path }) => ({ path, why: t("skillNameUnusable") })),
		...left.rows
			.filter((file) => switches[file.source])
			.map((file) => ({ path: file.path, why: t("noDescription") })),
		...taken.map((file) => ({ path: file.path, why: t("nameTaken", shown(file.by)) })),
	];
	return (
		<>
			{skills.length === 0 ? (
				<Line line="none" />
			) : (
				<>
					<RowNote data={{ "data-skills-heading": "" }}>{t(HEADINGS[heading])}</RowNote>
					<RowList>
						{skills.map(({ name, path, disableModelInvocation }) => (
							<SkillRow file={shown(path)} key={path} mentionOnly={disableModelInvocation} name={name} />
						))}
					</RowList>
				</>
			)}
			{skipped.length === 0 ? null : (
				<>
					<RowNote data={{ "data-skills-skipped-heading": "" }}>{t("skillsSkipped")}</RowNote>
					<RowList>
						{skipped.map(({ path, why }) => (
							<SkippedRow file={shown(path)} key={path} path={path} why={why} />
						))}
					</RowList>
				</>
			)}
		</>
	);
});

/**
 * A skill's row, folded to its name (and for one the agent gets only when mentioned, `mentionOnly`: left out of its
 * list of skills, that it does); unfolded, its file as shown too (`~…` below the home).
 */
const SkillRow = memo(function SkillRow({
	name,
	file,
	mentionOnly,
}: {
	readonly name: string;
	readonly file: string;
	readonly mentionOnly: boolean;
}) {
	const { t } = useMessages(messages);
	const mention = mentionOnly ? [t("skillMentionOnly")] : [];
	return (
		<FoldedRow
			data={{ "data-skills-skill": name, "data-skills-mention-only": mentionOnly ? "" : undefined }}
			folded={[name, ...mention].join("\n")}
			whole={[name, file, ...mention].join("\n")}
		/>
	);
});

/** A skill file left out, folded to its folder's name and why; unfolded, its file as shown (`file`) and why. */
const SkippedRow = memo(function SkippedRow({
	path,
	file,
	why,
}: {
	readonly path: string;
	readonly file: string;
	readonly why: string;
}) {
	const folder = parentPath(path);
	return (
		<FoldedRow
			data={{ "data-skills-skipped": path }}
			folded={`${folder === undefined ? path : lastName(folder)}\n${why}`}
			whole={`${file}\n${why}`}
		/>
	);
});

/** A row showing `folded` (two lines at most), opening to `whole` and closing again when chosen, as an accordion. */
function FoldedRow({
	folded,
	whole,
	data,
}: {
	readonly folded: string;
	readonly whole: string;
	readonly data: ComponentProps<typeof TextRow>["data"];
}) {
	const [open, setOpen] = useState(false);
	return (
		<TextRow
			data={{ ...data, "data-open": open ? "" : undefined }}
			empty=""
			onChoose={() => setOpen(!open)}
			text={open ? whole : folded}
			whole={open}
		/>
	);
}

/** What `Skills` reads of the list: how the look stands, the skills and the files skipped. */
const FOUND = ["status", "skills", "skipped"] as const;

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
