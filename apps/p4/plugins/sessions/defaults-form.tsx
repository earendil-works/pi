// The session defaults' form (target §20, "Session defaults"; "Flat settings screens"): one whole thing, every field
// set (`null` a value of each): the model new sessions start with (the model picker over the models a new session's
// agents there are offered, or none), where they work (a folder of their own on This device, or a folder on a machine
// the person may use there), and whether people from above see them; the view they open with is kept as it is (a new
// one's from the nearest above). It shows the live value and keeps only what the person changed. The Settings part
// saves only those fields (`setFields`, merged with the stored values in the store's commit), so another editor's
// change to a field they left alone stays, also one saved at the same moment; the make form makes the person's changes
// over the value it started from. The kind's make step (`DefaultsMake`: prefilled from the thing it overrides, else
// the nearest defaults above, each start kept once read while the sheet is open; the sheet's name first and one Make)
// and its Settings part (`DefaultsSettings`: shown to a reader, saved by an Edit holder unless shown read-only). One
// column, desktop and phone alike.

import { Button, Fieldset, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import {
	type FolderPath,
	type MachineId,
	type ModelChoice,
	SessionDefaultsKind,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	type MakeProps,
	ModelPicker,
	type OverriddenStart,
	type ReadOf,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useNewSessionModels,
	useOverriddenStart,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useRef, useState } from "react";
import { FIRST_DEFAULTS, type SessionDefaults } from "./contract.ts";
import { LocationField, OWN } from "./location-field.tsx";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";
import { LocationWords, StartLocationPickerView } from "./start-location-picker.tsx";

/** How a make form's hold of the thing it overrides stands, for a page test. */
type Source = OverriddenStart<unknown>["source"];

/**
 * The make form: the form, starting from the thing it overrides when given (Override here), else from the nearest
 * defaults the person sees at or above `workspace`, else the first ones, so a thing made here carries every value from
 * above; the sheet's name field first, its submit hands the defaults on.
 */
export function DefaultsMake({ overrides, ...props }: MakeProps<{ readonly defaults: SessionDefaults }>) {
	return overrides === undefined ? <FromNearest {...props} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from the nearest defaults (else the first ones): their first value known is the form's start
 * and stays, also while the nearest change under the open sheet (another page's Defaults made here, which refuses this
 * make), so the form never leaves under the person's pointer and Make shows the refusal.
 */
function FromNearest(props: MakeProps<{ readonly defaults: SessionDefaults }>) {
	const { defaults, known } = useNearestDefaults(props.workspace);
	const [start, setStart] = useState<SessionDefaults>();
	if (start === undefined && known) setStart(defaults ?? FIRST_DEFAULTS);
	return start === undefined ? null : <MakeForm {...props} value={start} />;
}

/**
 * The make form starting from `thing`'s values (the defaults it overrides, in effect here from above), as
 * `useOverriddenStart` keeps them: the first read, also once they can't be read any more, or the first ones where they
 * can't be read from the start.
 */
function FromThing({
	thing,
	...props
}: MakeProps<{ readonly defaults: SessionDefaults }> & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		SessionDefaultsKind,
		props.workspace,
		thing,
		useDefaults,
		FIRST_DEFAULTS,
	);
	return start === undefined ? null : <MakeForm {...props} source={source} value={start} />;
}

/** The defaults, as Read gives them. */
const useDefaults = (read: ReadOf<typeof SessionDefaultsKind> | undefined) => useWatch(read?.defaults);

/**
 * The make form over `value`: the name first, the fields, the submit; `source`, how the hold of the thing it overrides
 * stands, for a page test.
 */
function MakeForm({
	workspace,
	name,
	submit,
	blocked,
	onReady,
	value,
	source,
}: MakeProps<{ readonly defaults: SessionDefaults }> & {
	readonly value: SessionDefaults;
	readonly source?: Source;
}) {
	return (
		<DefaultsForm
			before={name}
			blocked={blocked}
			done={submit}
			onDone={(changed) => onReady({ defaults: { ...value, ...changed } })}
			source={source}
			value={value}
			workspace={workspace}
		/>
	);
}

/**
 * The Settings part: the defaults as rows under their note, shown to a reader (Read) and changed by a caller with Edit
 * at once, each row only its own field (`setFields`: another editor's change to the others stays), unless the screen
 * showing them writes elsewhere (`readOnly`: defaults from above): the model and thinking level (the model picker),
 * where new sessions work (the location picker: a new folder each, or a folder on a machine), and whether people from
 * above see them. No Save.
 */
export function DefaultsSettings({ workspace, ref, readOnly }: ThingSettingsProps<typeof SessionDefaultsKind>) {
	const value = useWatch(withTicks(ref, "read")?.defaults);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const models = useNewSessionModels(workspace);
	const action = useAction();
	const { t } = useMessages(messages);
	if (value === undefined) return null;
	const set =
		edit === undefined
			? undefined
			: (changed: Partial<SessionDefaults>) => action.run((ctx) => edit.setFields(changed, ctx));
	return (
		<Stack gap="xxSmall">
			<RowNote>{t("defaultsNote")}</RowNote>
			<RowList data={{ "data-sessions-defaults": "" }}>
				<ValueRow
					control={
						<ModelPicker
							models={models}
							onChange={set === undefined ? undefined : (model) => set({ model })}
							value={value.model}
							variant="ghost"
						/>
					}
					label={t("model")}
				/>
				<ValueRow
					control={
						set === undefined ? (
							<LocationWords value={value.location} workspace={workspace} />
						) : (
							<StartLocationPickerView
								onChange={(location) => set({ location })}
								value={value.location}
								workspace={workspace}
							/>
						)
					}
					label={t("folderRow")}
				/>
				<SwitchRow
					checked={value.shared}
					data={{ "data-sessions-shared": "" }}
					disabled={action.pending}
					label={t("shared")}
					onChange={set === undefined ? undefined : (shared) => set({ shared })}
				/>
			</RowList>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** One edit of a field: its value, and its number (each edit of the form gets the next one). */
type Edit<T> = { readonly value: T; readonly n: number };

/** What the person changed: each field absent while untouched (the live value shows); a model `null` is chosen. */
type Edits = {
	readonly model?: Edit<ModelChoice | null>;
	readonly machine?: Edit<MachineId>;
	readonly folder?: Edit<string>;
	readonly shared?: Edit<boolean>;
};

/**
 * What of `now` a save of `sent` didn't carry: each field edited again since (its edit's number not the one sent), so
 * an edit made while the save was under way stays, also one back to the value that save sent.
 */
function unsent(now: Edits, sent: Edits): Edits {
	return {
		...(now.model?.n === sent.model?.n ? {} : { model: now.model }),
		...(now.machine?.n === sent.machine?.n ? {} : { machine: now.machine }),
		...(now.folder?.n === sent.folder?.n ? {} : { folder: now.folder }),
		...(now.shared?.n === sent.shared?.n ? {} : { shared: now.shared }),
	};
}

/**
 * The form over the live `value` in `workspace`: `onDone` with the fields the person changed (the location whole when
 * its machine or folder changed), once the location is complete (a machine and a full path), and `saved` to call once
 * they are stored (the fields that save carried follow the value again; edits made since stay); read-only without
 * `done`.
 */
function DefaultsForm({
	workspace,
	value,
	before,
	blocked = false,
	done,
	onDone,
	source,
}: {
	readonly workspace: WorkspaceId;
	readonly value: SessionDefaults;
	/** The caller's own fields first (a make form's name). */
	readonly before?: ReactNode;
	/** The submit held (a make form's make out, or no name). */
	readonly blocked?: boolean;
	readonly done: string | undefined;
	readonly onDone: (changed: Partial<SessionDefaults>, saved: () => void) => void;
	/** A make form's: how the hold of the thing it overrides stands (`data-sessions-defaults-source`, for a page test). */
	readonly source?: Source;
}) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const [edits, setEdits] = useState<Edits>({});
	/** The number of the form's last edit. */
	const counted = useRef(0);
	const edit = <K extends keyof Edits>(field: K, changed: NonNullable<Edits[K]>["value"]) =>
		setEdits((before) => ({ ...before, [field]: { value: changed, n: ++counted.current } }));
	const model = edits.model === undefined ? value.model : edits.model.value;
	const machine = edits.machine?.value ?? value.location?.machine ?? OWN;
	const folder = edits.folder?.value ?? value.location?.folder ?? "";
	const shared = edits.shared?.value ?? value.shared;
	const readOnly = done === undefined;
	const complete = machine === OWN || folder.startsWith("/");
	return (
		<form
			data-sessions-defaults
			data-sessions-defaults-source={source}
			onSubmit={(event) => {
				event.preventDefault();
				if (readOnly || !complete || blocked) return;
				// The location, whole, when the person changed its machine or folder; the folder as typed: a full path
				// (`complete`), checked again by `Location`'s schema at the wire.
				const moved = edits.machine !== undefined || edits.folder !== undefined;
				const location = machine === OWN ? null : { machine, folder: folder as FolderPath };
				const changed: Partial<SessionDefaults> = {
					...(edits.model === undefined ? {} : { model }),
					...(moved ? { location } : {}),
					...(edits.shared === undefined ? {} : { shared }),
				};
				onDone(changed, () => setEdits((now) => unsent(now, edits)));
			}}
		>
			<Stack gap="small">
				{before}
				<Fieldset.Root>
					<Fieldset.Legend>{t("model")}</Fieldset.Legend>
					<Stack align="center" direction="row" gap="xSmall" wrap="wrap">
						<ModelPicker
							models={models}
							onChange={readOnly ? undefined : (choice) => edit("model", choice)}
							value={model}
						/>
						{readOnly || model === null ? null : (
							<Button
								data-sessions-no-model
								hierarchy="tertiary"
								onClick={() => edit("model", null)}
								type="button"
							>
								{t("noModel")}
							</Button>
						)}
					</Stack>
				</Fieldset.Root>
				<LocationField
					folder={folder}
					machine={machine}
					onFolder={(next) => edit("folder", next)}
					onMachine={(next) => edit("machine", next)}
					readOnly={readOnly}
					workspace={workspace}
				/>
				<SelectionControlAndLabel
					control={
						<Switch.Root
							checked={shared}
							data-sessions-shared
							disabled={readOnly}
							onCheckedChange={(checked) => edit("shared", checked)}
						>
							<Switch.Thumb />
						</Switch.Root>
					}
				>
					{t("shared")}
				</SelectionControlAndLabel>
				{readOnly ? null : (
					<Button data-sessions-defaults-done disabled={!complete || blocked} type="submit">
						{done}
					</Button>
				)}
			</Stack>
		</form>
	);
}
