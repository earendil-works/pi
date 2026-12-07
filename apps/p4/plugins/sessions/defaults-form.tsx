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

import {
	Button,
	Dropdown,
	Field,
	Fieldset,
	Input,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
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
	type ThingSettingsProps,
	useAction,
	useMachines,
	useMessages,
	useNewSessionModels,
	useThing,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useRef, useState } from "react";
import { FIRST_DEFAULTS, type SessionDefaults, type SessionDefaultsId } from "./contract.ts";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";

/** How a make form's hold of the thing it overrides stands (`useThing`'s answer), for a page test. */
type Source = "loading" | "ready" | "denied";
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
 * The make form starting from `thing`'s values (the defaults it overrides, in effect here from above): their first
 * value read is the form's start and stays, also once the person can't read them any more (the place went quiet while
 * the sheet is open), so Make stores the values shown; from the first ones where they can't be read from the start
 * (denied or gone, or let in without Read). A transient failure still loads.
 */
function FromThing({
	thing,
	...props
}: MakeProps<{ readonly defaults: SessionDefaults }> & { readonly thing: ThingId }) {
	// `overrides` comes from the sheet's offer of this kind: a session defaults thing.
	const held = useThing(SessionDefaultsKind, props.workspace, thing as SessionDefaultsId);
	const read = held.kind === "ready" ? withTicks(held.ref, "read") : undefined;
	const value = useWatch(read?.defaults);
	const unreadable = held.kind === "denied" || (held.kind === "ready" && read === undefined);
	const [start, setStart] = useState<SessionDefaults>();
	if (start === undefined && value !== undefined) setStart(value);
	else if (start === undefined && unreadable) setStart(FIRST_DEFAULTS);
	return start === undefined ? null : <MakeForm {...props} source={held.kind} value={start} />;
}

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
 * The Settings part: the defaults, shown to a reader (Read) and saved by a caller with Edit, unless the screen showing
 * them writes elsewhere (`readOnly`: a level's settings screen showing defaults from above).
 */
export function DefaultsSettings({ workspace, ref, readOnly }: ThingSettingsProps<typeof SessionDefaultsKind>) {
	const value = useWatch(withTicks(ref, "read")?.defaults);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const action = useAction();
	const { t } = useMessages(messages);
	if (value === undefined) return null;
	return (
		<Stack gap="xSmall">
			<DefaultsForm
				done={edit === undefined ? undefined : t("save")}
				// A form that turns read-only (Edit revoked, the thing now from above) drops the person's unsaved edits:
				// it shows the stored value. Keyed by the mode only, so edits survive the value's live updates.
				key={edit === undefined ? "read" : "edit"}
				onDone={(changed, saved) =>
					action.run(async (ctx) => {
						// `done` is given only with Edit. Only the fields changed: another editor's save of others stays.
						await edit!.setFields(changed, ctx);
						saved();
					})
				}
				value={value}
				workspace={workspace}
			/>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** The location choice's value for a folder of its own (no machine has this id). */
const OWN = "" as MachineId;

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
	const machines = useMachines(workspace);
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
	// The machines the person may use here (the one chosen kept, so a saved choice still shows).
	const usable = (machines ?? []).filter((row) => row.usable || row.machine === machine);
	const items = [
		{ value: OWN, label: t("ownFolder") },
		...usable.map(({ machine, name }) => ({ value: machine, label: name })),
	];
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
				<Dropdown.Root
					disabled={readOnly}
					items={items}
					// An item's value: a listed machine's id, or `OWN`.
					onValueChange={(next: string | null) => edit("machine", (next ?? OWN) as MachineId)}
					value={machine}
				>
					<Dropdown.Label>{t("location")}</Dropdown.Label>
					<Dropdown.Trigger data-sessions-location>
						<Dropdown.Value />
						<Dropdown.Icon />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									{items.map((item) => (
										<Dropdown.Item
											data-sessions-location-item={item.value}
											key={item.value}
											value={item.value}
										>
											<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
				{machine === OWN ? null : (
					<Field.Root>
						<Field.Label>{t("folder")}</Field.Label>
						<Input
							data-sessions-folder
							onChange={(event) => edit("folder", event.currentTarget.value)}
							placeholder={t("folderPlaceholder")}
							readOnly={readOnly}
							value={folder}
						/>
						{complete ? null : <Field.Description>{t("fullPath")}</Field.Description>}
					</Field.Root>
				)}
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
