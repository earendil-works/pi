// The prompt templates kind's page parts: its make form (`TemplatesMake`) and its Settings part (`TemplatesSettings`).
// The templates listed under the switches are held as the person: the machine rule decides. One column, desktop and
// phone alike.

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
import { TemplatesKind, type TemplatesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { offered } from "./offered.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";
import { type SWITCHES, type SwitchesLook, SwitchesMake, SwitchRows } from "./switches-form.tsx";
import { unpickable } from "./template-file.ts";
import { type Template, type TemplateSource, TemplatesList } from "./templates-list.ts";

/** The templates' texts and data attributes in the shared switch parts. */
const LOOK: SwitchesLook = {
	prefix: "templates",
	note: "templatesNote",
	labels: { user: "templatesUser", project: "templatesProject" },
};

/** The make form (`SwitchesMake`). */
export function TemplatesMake(props: MakeProps<InputOf<typeof TemplatesKind>>) {
	return <SwitchesMake {...props} kind={TemplatesKind} look={LOOK} />;
}

/**
 * The Settings part: the note and the switches, turned with Edit where the part isn't read-only, then the templates
 * they give at the place shown; nothing without Read.
 */
export function TemplatesSettings({
	workspace,
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof TemplatesKind, typeof SWITCHES>) {
	const { t } = useMessages(messages);
	const switches = held.data;
	const set = readOnly ? undefined : held.can.edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-templates-note": "" }}>{t("templatesNote")}</RowNote>
			<SwitchRows held={held} look={LOOK} set={set} values={switches} />
			<ManageSetting held={held} readOnly={readOnly} />
			<PlaceList
				kind={TemplatesKind}
				Line={Line}
				list={(at) => <Templates {...at} switches={switches} />}
				thing={thing}
				workspace={workspace}
			/>
		</Stack>
	);
}

/**
 * The templates the switches shown offer at the location, and the files left out. Memoized, as its rows by their
 * fields: the Settings part's own changes (a call pending, its refusal) draw none of it again, and a new list (new
 * objects with every change) draws only the rows that changed.
 */
const Templates = memo(function Templates({
	workspace,
	machine,
	folder,
	switches,
	heading,
}: ListAt & { readonly switches: TemplatesSwitches }) {
	const { t } = useMessages(messages);
	const hold = useHeld(TemplatesList, { workspace, machine, folder }, LOOKED);
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	if (hold.kind === "loading") return <Line line="reading" />;
	const { looked } = hold.held.data;
	if (looked.kind !== "found") return <Line line={looked.kind} />;
	const { offered: kept, taken } = offered(looked.templates, switches);
	// A name no person can pick (`/` can't type it, or the composer's own command takes it): left out, saying why.
	const templates = kept.filter(({ name }) => unpickable(name) === undefined);
	const skipped = [
		...kept.flatMap(({ name, path, source }) => {
			const why = unpickable(name);
			if (why === undefined) return [];
			return [
				{ path, source, why: why === "untypable" ? t("templateNameUnusable") : t("templateNameCommand", name) },
			];
		}),
		...taken.map(({ path, source, by }) => ({ path, source, why: t("nameTaken", by) })),
	];
	return (
		<>
			{templates.length === 0 ? (
				<Line line="none" />
			) : (
				<>
					<RowHeading>
						<span data-templates-heading="">{t(HEADINGS[heading])}</span>
					</RowHeading>
					<RowList>
						{templates.map(({ name, description, argumentHint, path, source }) => (
							<TemplateRow
								argumentHint={argumentHint}
								description={description}
								key={path}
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
						<span data-templates-skipped-heading="">{t("templatesSkipped")}</span>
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

/** A template file left out: its source, path and reason. */
const SkippedRow = memo(function SkippedRow({
	path,
	source,
	why,
}: {
	readonly path: string;
	readonly source: TemplateSource;
	readonly why: string;
}) {
	const { t } = useMessages(messages);
	return (
		<TextRow
			data={{ "data-templates-skipped": path }}
			empty=""
			text={`${t(LOOK.labels[source])} · ${path}\n${why}`}
			whole
		/>
	);
});

/** A template's row, one line each: its command and source, its description and argument hint where it has them, its file. */
const TemplateRow = memo(function TemplateRow({
	name,
	description,
	argumentHint,
	path,
	source,
}: Pick<Template, "name" | "description" | "argumentHint" | "path" | "source">) {
	const { t } = useMessages(messages);
	const hint = argumentHint === undefined ? "" : t("argumentHint", argumentHint);
	const lines = [`/${name} · ${t(LOOK.labels[source])}`, description, hint, path].filter((line) => line !== "");
	return <TextRow data={{ "data-templates-template": name }} empty="" text={lines.join("\n")} whole />;
});

/** What `Templates` reads of the list: its look. */
const LOOKED = ["looked"] as const;

/** Each heading's text. */
const HEADINGS = { session: "templatesSession", new: "templatesNew" } as const;

/** Each one-line state's text. */
const LINES = {
	reading: "templatesReading",
	failed: "templatesFailed",
	other: "templatesOther",
	none: "templatesNone",
	denied: "templatesDenied",
	nowhere: "templatesNowhere",
} as const;

/** One line under the switches instead of the templates. */
function Line({ line }: { readonly line: PlaceLine }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-templates-state": line }}>{t(LINES[line])}</RowNote>;
}
