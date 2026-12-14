// The session defaults' rows (target §20, "Session defaults"; "Flat settings screens"): one whole thing, every field
// set (`null` a value of each): the model new sessions start with (the model picker's rows over the models a new
// session's agents there are offered, No model in its list), where they work (the folder picker: This device's home, or
// a folder on a machine the person may use there), and whether people here see them; the view they open with is kept as
// it is (a new one's from the nearest above). The same rows, under the same note, are the kind's Settings part
// (`DefaultsSettings`: shown to a reader, each row applied at once by an Edit holder, only its own field, `setFields`,
// so another editor's change to a field they left alone stays, also one saved at the same moment; read only where the
// host shows them so) and its make step (`DefaultsMake`: starting from the thing it overrides, else the nearest
// defaults above, else the first ones, each start kept once read while the sheet is open; always ready, the frame's
// Make hands the whole defaults on). One column, desktop and phone alike.

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	type OverriddenStart,
	type ReadOf,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useState } from "react";
import { FIRST_DEFAULTS, type SessionDefaults, SessionDefaultsKind } from "./contract.ts";
import { LocationPickerView } from "./location-picker.tsx";
import { LocationWords } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";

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
 * make), so the form never leaves under the person's pointer and Make shows the refusal. Defaults that failed are no
 * start: their words, and Make held, until they are read (never the first ones in their place, which share what a
 * private place above keeps).
 */
function FromNearest(props: MakeProps<{ readonly defaults: SessionDefaults }>) {
	const nearest = useNearestDefaults(props.workspace);
	const [start, setStart] = useState<SessionDefaults>();
	if (start === undefined && nearest.kind === "ready") setStart(nearest.defaults ?? FIRST_DEFAULTS);
	if (start !== undefined) return <MakeForm {...props} value={start} />;
	return nearest.kind === "failed" ? <NoStart error={nearest.error} onState={props.onState} /> : null;
}

/** Defaults that failed to read: their words, Make held saying them. */
function NoStart({
	error,
	onState,
}: {
	readonly error: string;
	readonly onState: MakeProps<{ readonly defaults: SessionDefaults }>["onState"];
}) {
	useMakeState(onState, () => ({ kind: "missing", line: error }), [error]);
	return <ErrorLine text={error} />;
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
 * The make form over `value`: the rows, each change kept here and the whole defaults told to the frame; `source`, how
 * the hold of the thing it overrides stands, for a page test.
 */
function MakeForm({
	workspace,
	onState,
	value,
	source,
}: MakeProps<{ readonly defaults: SessionDefaults }> & {
	readonly value: SessionDefaults;
	readonly source?: Source;
}) {
	const [defaults, setDefaults] = useState(value);
	useMakeState(onState, () => ({ kind: "ready", input: { defaults } }), [defaults]);
	return (
		<div data-sessions-defaults-source={source}>
			<DefaultsRows
				onChange={(changed) => setDefaults({ ...defaults, ...changed })}
				value={defaults}
				workspace={workspace}
			/>
		</div>
	);
}

/** What the Settings part reads: the defaults (Read's, which everyone let in on them has). */
export const DEFAULTS = ["defaults"] as const;

/**
 * The Settings part: the defaults as rows under their note, shown to a reader (Read) and changed by a caller with Edit
 * at once, each row only its own field (`setFields`: another editor's change to the others stays), unless the screen
 * showing them writes elsewhere (`readOnly`: defaults from above): the model and the thinking level (the model
 * picker's rows), where new sessions work (the folder picker: This device's home, or a folder on a machine), and
 * whether people here see them. No Save.
 */
export function DefaultsSettings({
	workspace,
	held,
	readOnly,
}: ThingSettingsProps<typeof SessionDefaultsKind, typeof DEFAULTS>) {
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	return (
		<>
			<DefaultsRows
				disabled={action.pending}
				onChange={
					// Live picks: one while the last is out goes too (`overlap`), the latest wins.
					edit === undefined ? undefined : (changed) => void action.overlap((ctx) => edit.setFields(changed, ctx))
				}
				value={held.data.defaults}
				workspace={workspace}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

/**
 * The rows over `value` under their note: the model and thinking level (No model in the model's list), where new
 * sessions work, whether people here see them; each change handed to `onChange` (read only without it).
 */
function DefaultsRows({
	workspace,
	value,
	onChange,
	disabled = false,
}: {
	readonly workspace: WorkspaceId;
	readonly value: SessionDefaults;
	readonly onChange: ((changed: Partial<SessionDefaults>) => void) | undefined;
	readonly disabled?: boolean;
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
					onChange={onChange === undefined ? undefined : (model) => onChange({ model })}
					onNone={onChange === undefined ? undefined : () => onChange({ model: null })}
					value={value.model}
					variant="rows"
				/>
				<ValueRow
					control={
						onChange === undefined ? (
							<LocationWords look="row" value={value.location} workspace={workspace} />
						) : (
							<LocationPickerView
								look="row"
								onChange={(location) => onChange({ location })}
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
					disabled={disabled}
					label={t("shared")}
					onChange={onChange === undefined ? undefined : (shared) => onChange({ shared })}
				/>
			</RowList>
			{held.kind === "failed" || held.kind === "unavailable" ? (
				<ErrorLine text={held.kind === "failed" ? held.error : held.why} />
			) : null}
		</>
	);
}
