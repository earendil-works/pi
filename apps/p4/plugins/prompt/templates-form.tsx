// The prompt templates kind's page parts: its make form (`TemplatesMake`, the shared `SwitchesMake`: the note and the
// two switches, starting from the thing it overrides when the sheet gives one, else both on; always ready) and its
// Settings part (`TemplatesSettings`: the note and the switches, turned with Edit, each turn saved at once, unless the
// host shows the part read-only). Under the switches, at every place, the templates a person there may pick
// (`PlaceList`, as the skills' part): in a session where its main conversation works now ("This session offers:"); at a
// project or Global where new sessions there start ("New sessions here offer:"). As the server finds them there
// (`TemplatesList`, held as the person: the machine rule decides), kept by the switches shown: one row per template,
// its name, its description, its argument hint and its file's full path; then the template files left out, each its
// path and the file whose template has its name. One line instead for "Reading…", a machine that can't be reached, a
// reader the machine isn't given to, a session working nowhere, a nearer prompt templates thing in effect, and none
// found. One column, desktop and phone alike.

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
import { TemplatesKind, type TemplatesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";
import { type SwitchesLook, SwitchesMake, SwitchRows, useSwitches } from "./switches-form.tsx";
import { type Template, TemplatesList } from "./templates-list.ts";

/** The templates' texts and data attributes in the shared switch parts. */
const LOOK: SwitchesLook = {
	prefix: "templates",
	note: "templatesNote",
	labels: { user: "templatesUser", project: "templatesProject" },
};

/** The make form (`SwitchesMake`). */
export function TemplatesMake(props: MakeProps<TemplatesSwitches>) {
	return <SwitchesMake {...props} kind={TemplatesKind} look={LOOK} />;
}

/**
 * The Settings part: the note and the switches, turned with Edit where the part isn't read-only, then the templates
 * they give at the place shown; nothing without Read.
 */
export function TemplatesSettings({ workspace, thing, ref, readOnly }: ThingSettingsProps<typeof TemplatesKind>) {
	const action = useAction();
	const { t } = useMessages(messages);
	const switches = useSwitches(withTicks(ref, "read"));
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	if (switches === undefined) return null;
	const set = edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-templates-note": "" }}>{t("templatesNote")}</RowNote>
			<SwitchRows
				disabled={action.pending}
				look={LOOK}
				onTurn={set === undefined ? undefined : (name, on) => action.run((ctx) => set({ [name]: on }, ctx))}
				values={switches}
			/>
			<ErrorLine text={action.error} />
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

/** The templates the server finds at the location, kept by the switches shown, and the files left out. */
function Templates({
	workspace,
	machine,
	folder,
	switches,
	heading,
}: ListAt & { readonly switches: TemplatesSwitches }) {
	const { t } = useMessages(messages);
	const held = useHeld(TemplatesList, { workspace, machine, folder });
	const state = useRefState(held);
	const found = useWatch(useLive(held)?.templates);
	if (state?.kind === "failed" && state.cause.kind === "denied") return <Line line="denied" />;
	if (found === undefined || found.kind === "reading") return <Line line="reading" />;
	if (found.kind === "failed") return <Line line="failed" />;
	const templates = found.templates.filter((template) => switches[template.source]);
	const skipped = found.skipped.filter((file) => switches[file.source]);
	return (
		<>
			{templates.length === 0 ? (
				<Line line="none" />
			) : (
				<>
					<RowNote data={{ "data-templates-heading": "" }}>{t(HEADINGS[heading])}</RowNote>
					<RowList>
						{templates.map((template) => (
							<TemplateRow key={template.path} template={template} />
						))}
					</RowList>
				</>
			)}
			{skipped.length === 0 ? null : (
				<>
					<RowNote data={{ "data-templates-skipped-heading": "" }}>{t("templatesSkipped")}</RowNote>
					<RowList>
						{skipped.map((file) => (
							<TextRow
								data={{ "data-templates-skipped": file.path }}
								empty=""
								key={file.path}
								text={`${file.path}\n${t("nameTaken", file.by)}`}
								whole
							/>
						))}
					</RowList>
				</>
			)}
		</>
	);
}

/** A template's row, one line each: its name, its description and argument hint where it has them, its file. */
function TemplateRow({ template }: { readonly template: Template }) {
	const { t } = useMessages(messages);
	const hint = template.argumentHint === undefined ? "" : t("argumentHint", template.argumentHint);
	const lines = [template.name, template.description, hint, template.path].filter((line) => line !== "");
	return <TextRow data={{ "data-templates-template": template.name }} empty="" text={lines.join("\n")} whole />;
}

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
function Line({ line }: { readonly line: PlaceLine | "failed" | "none" }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-templates-state": line }}>{t(LINES[line])}</RowNote>;
}
