// The session defaults' rows (target §20, "Session defaults"): the kind's Settings part and its make step.
// In Settings each row writes only its own field (`setFields`), so another editor's change to a field they left alone
// stays, also one saved at the same moment. One column, desktop and phone alike.

import type { Context, Host, InputOf, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ManageOff } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	type OverriddenStart,
	type Owned,
	type Result,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useHost,
	useMakeState,
	useMessages,
	useOverriddenStart,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ManageDraft, ManageSetting } from "@earendil-works/pi-roam/v1/web/harness";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { startTransition, useOptimistic, useRef, useState } from "react";
import { FIRST_DEFAULTS, type SessionDefaults, SessionDefaultsKind } from "./contract.ts";
import { LocationPickerView } from "./location-picker.tsx";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";

/** How a make form's hold of the thing it overrides stands, for a page test. */
type Source = OverriddenStart<unknown>["source"];

/**
 * The make form: the form, starting from the thing it overrides when given (Override here), else from the nearest
 * defaults the person sees at or above `workspace`, else the first ones, so a thing made here carries every value from
 * above; the sheet's name field first, its submit hands the defaults on.
 */
export function DefaultsMake({ overrides, ...props }: MakeProps<InputOf<typeof SessionDefaultsKind>>) {
	return overrides === undefined ? <FromNearest {...props} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from the nearest defaults (else the first ones): their first value known is the form's start
 * and stays, also while the nearest change under the open sheet (another page's Defaults made here, which refuses this
 * make), so the form never leaves under the person's pointer and Make shows the refusal. Defaults that failed are no
 * start: their words, and Make held, until they are read (never the first ones in their place, which share what a
 * private place above keeps).
 */
function FromNearest(props: MakeProps<InputOf<typeof SessionDefaultsKind>>) {
	const nearest = useNearestDefaults(props.workspace);
	const [start, setStart] = useState<SessionDefaults>();
	if (start === undefined && nearest.kind === "ready") setStart(nearest.defaults ?? FIRST_DEFAULTS);
	if (start !== undefined) return <MakeForm {...props} off={ON} value={start} />;
	return nearest.kind === "failed" ? <NoStart error={nearest.error} onState={props.onState} /> : null;
}

/** Agents in the place can change them: what a thing made anew starts with. */
const ON: ManageOff = [];

/** Defaults that failed to read: their words, Make held saying them. */
function NoStart({
	error,
	onState,
}: {
	readonly error: string;
	readonly onState: MakeProps<InputOf<typeof SessionDefaultsKind>>["onState"];
}) {
	useMakeState(onState, () => ({ kind: "missing", line: error }), [error]);
	return <ErrorLine text={error} />;
}

/**
 * The make form starting from `thing`'s values (the defaults it overrides, in effect here from above), as
 * `useOverriddenStart` keeps them: the first read, also once they can't be read, or the first ones where they
 * can't be read from the start.
 */
function FromThing({ thing, ...props }: MakeProps<InputOf<typeof SessionDefaultsKind>> & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		SessionDefaultsKind,
		props.workspace,
		thing,
		MAKE_READ,
		({ defaults, disabled }) => ({ defaults, disabled }),
		FIRST,
	);
	return start === undefined ? null : (
		<MakeForm {...props} off={start.disabled} source={source} value={start.defaults} />
	);
}

/**
 * The make form over `value`: the rows, each change kept here and the whole defaults told to the frame; `source`, how
 * the hold of the thing it overrides stands, for a page test.
 */
function MakeForm({
	blocked,
	prefill,
	workspace,
	onState,
	value,
	off,
	source,
}: MakeProps<InputOf<typeof SessionDefaultsKind>> & {
	readonly value: SessionDefaults;
	/** The switches off to start with (`MANAGED`). */
	readonly off: ManageOff;
	readonly source?: Source;
}) {
	// Suggestions initialize just the visible fields. The opening view always comes from the defaults we started from.
	const [defaults, setDefaults] = useState<SessionDefaults>(() => ({
		...value,
		...prefill?.defaults,
		opensWith: value.opensWith,
	}));
	const [disabled, setDisabled] = useState<ManageOff>(prefill?.disabled ?? off);
	useMakeState(onState, () => ({ kind: "ready", input: { defaults, disabled } }), [defaults, disabled]);
	return (
		<div data-sessions-defaults-source={source} inert={blocked}>
			<DefaultsRows
				onModel={(model) => setDefaults((current) => ({ ...current, model }))}
				onFolder={(location) => setDefaults((current) => ({ ...current, location }))}
				onShared={(shared) => setDefaults((current) => ({ ...current, shared }))}
				row={CheckRow}
				value={defaults}
				workspace={workspace}
			/>
			<ManageDraft blocked={blocked} off={disabled} onChange={setDisabled} />
		</div>
	);
}

/** What the make form reads of the defaults it overrides, and starts with where they can't be read. */
const MAKE_READ = ["defaults", "disabled"] as const;
const FIRST = { defaults: FIRST_DEFAULTS, disabled: ON };

/** What the Settings part reads: the defaults (Read's, which everyone let in on them has). */
export const DEFAULTS = ["defaults"] as const;

/**
 * The Settings part: the defaults' rows (see `DefaultsRows`), shown to a reader (Read) and changed by a caller with
 * Edit at once, each row only its own field (`setFields`: another editor's change to the others stays), unless the
 * screen showing them writes elsewhere (`readOnly`: defaults from above). The folder picker offers a new scratch folder
 * for each session or a folder on a machine. No Save.
 */
export function DefaultsSettings({
	thing,
	workspace,
	held,
	readOnly,
}: ThingSettingsProps<typeof SessionDefaultsKind, typeof DEFAULTS>) {
	const edit = readOnly ? undefined : held.can.edit;
	const value = held.data.defaults;
	return (
		<>
			{edit === undefined ? (
				<DefaultsRows value={value} workspace={workspace} />
			) : (
				<EditableDefaults edit={edit} thing={thing} value={value} workspace={workspace} />
			)}
			<ManageSetting held={held} readOnly={readOnly} />
		</>
	);
}

type Edit = NonNullable<ThingSettingsProps<typeof SessionDefaultsKind, typeof DEFAULTS>["held"]["can"]["edit"]>;

/** The permission owns the pending picks: losing Edit returns to the saved values. */
function EditableDefaults({
	edit,
	thing,
	value,
	workspace,
}: {
	readonly edit: Edit;
	readonly thing: ThingId;
	readonly value: SessionDefaults;
	readonly workspace: WorkspaceId;
}) {
	const model = usePick(edit, value.model, "overlap", (choice, ctx) => edit.setFields({ model: choice }, ctx));
	const folder = usePick(edit, value.location, { folderOf: thing }, (location, ctx) =>
		edit.setFields({ location }, ctx),
	);
	const sharing = useAction(edit);
	return (
		<DefaultsRows
			sharingPending={sharing.pending}
			modelError={model.error}
			folderError={folder.error}
			shareError={sharing.error}
			onModel={model.pick}
			onFolder={folder.pick}
			onShared={(shared) => void sharing.run((ctx) => edit.setFields({ shared }, ctx))}
			value={{ ...value, model: model.shown, location: folder.shown }}
			workspace={workspace}
		/>
	);
}

type Write = Promise<Result<SessionDefaults>>;

// Only outstanding calls, not draft data. Two visits to the same defaults share the last placement on this page.
const placements = new WeakMap<Host, Map<ThingId, Write>>();

/** The page's placement calls, keyed by the defaults being edited. */
function placementsOf(host: Host) {
	let writes = placements.get(host);
	if (writes === undefined) {
		writes = new Map();
		placements.set(host, writes);
	}
	return writes;
}

/**
 * Show the last pick immediately: a Thinking pick builds on the model just picked, not its predecessor.
 * Model writes can overlap. A folder needs placement before it commits, so only those writes wait their turn.
 * Keep the object held from each pick, even while queued, and show only the latest pick's refusal.
 */
function usePick<T>(
	edit: Owned,
	saved: T,
	order: "overlap" | { readonly folderOf: ThingId },
	save: (value: T, ctx: Context) => Promise<SessionDefaults>,
) {
	const action = useAction(edit);
	const [shown, show] = useOptimistic(saved);
	const [error, setError] = useState<string>();
	const last = useRef<Write>(undefined);
	const host = useHost();
	function pick(value: T) {
		setError(undefined);
		startTransition(async () => {
			show(value);
			const folders = placementsOf(host);
			const previous = order === "overlap" ? undefined : folders.get(order.folderOf);
			const write = action.overlap(async (ctx) => {
				if (previous !== undefined) await previous;
				return save(value, ctx);
			});
			last.current = write;
			if (order !== "overlap") folders.set(order.folderOf, write);
			const result = await write;
			if (order !== "overlap" && folders.get(order.folderOf) === write) folders.delete(order.folderOf);
			if (last.current !== write) return;
			last.current = undefined;
			if (result.kind === "failed") setError(result.error);
		});
	}
	// React retains optimistic values until *all* overlapping transitions finish. A refused pick must already
	// be gone when the person changes Thinking, even if a folder is still being placed.
	return { shown: error === undefined ? shown : saved, pick, error };
}

/**
 * The rows over `value` under their note: the model and thinking level (No model in the model's list), where new
 * sessions work, whether people here see them; read only without the corresponding handlers.
 */
function DefaultsRows({
	workspace,
	value,
	onModel,
	onFolder,
	onShared,
	sharingPending = false,
	modelError,
	folderError,
	shareError,
	row: Row = SwitchRow,
}: {
	readonly workspace: WorkspaceId;
	readonly value: SessionDefaults;
	readonly onModel?: (model: SessionDefaults["model"]) => void;
	readonly onFolder?: (location: SessionDefaults["location"]) => void;
	readonly onShared?: (shared: boolean) => void;
	readonly sharingPending?: boolean;
	readonly modelError?: string | undefined;
	readonly folderError?: string | undefined;
	readonly shareError?: string | undefined;
	readonly row?: typeof CheckRow;
}) {
	const held = useSessionModels(workspace, "new");
	const models = held.kind === "ready" ? held.rows : undefined;
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("defaultsNote")}</RowNote>
			<RowList data={{ "data-sessions-defaults": "" }}>
				<ModelPicker
					models={models}
					onChange={onModel}
					onNone={onModel === undefined ? undefined : () => onModel(null)}
					value={value.model}
					variant="rows"
				/>
				<RowError text={held.kind === "failed" ? held.error : held.kind === "unavailable" ? held.why : undefined} />
				<RowError text={modelError} />
				<ValueRow
					control={
						<LocationPickerView
							look="row"
							onChange={onFolder}
							takes="choice"
							value={value.location}
							workspace={workspace}
						/>
					}
					label={t("folderRow")}
				/>
				<RowError text={folderError} />
				<Row
					checked={value.shared}
					data={{ "data-sessions-shared": "" }}
					disabled={sharingPending}
					label={t("shared")}
					onChange={onShared}
				/>
			</RowList>
			<ErrorLine text={shareError} />
		</>
	);
}

/** Keep a refusal directly below its row in the list. */
function RowError({ text }: { readonly text: string | undefined }) {
	return text === undefined ? null : (
		<li>
			<ErrorLine text={text} />
		</li>
	);
}
