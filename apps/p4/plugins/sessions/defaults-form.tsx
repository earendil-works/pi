// The session defaults' form (target §20, "Session defaults"; "Flat settings screens"): one whole thing, every field set
// (`null` a value of each): the model new sessions start with (the model picker over the models a new session's agents
// there are offered, or none), where they work (a folder of their own on This device, or a folder on a machine the
// person may use there), and whether people from above see them; the view they open with is kept as it is (none in a
// new one). It shows the live value and keeps only what the person changed, so a save writes their changes over the
// value as it is then (another editor's change to a field they left alone stays). The kind's make step (`DefaultsMake`:
// Next hands the input on) and its Settings part (`DefaultsSettings`: shown to a reader, saved by an Edit holder). One
// column, desktop and phone alike.

import {
	Button,
	Dropdown,
	Field,
	Input,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import { type ModelChoice, withTicks } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	ModelPicker,
	type ThingViewProps,
	useAction,
	useMachines,
	useMessages,
	useNewSessionModels,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { SessionDefaults, SessionDefaultsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What a new defaults thing starts with: no model, a folder of its own, shared, the kind's own view. */
const NEW_DEFAULTS: SessionDefaults = { model: null, location: null, shared: true, opensWith: null };

/** The make step: the form, its Next handing the defaults on. */
export function DefaultsMake({ workspace, onReady }: MakeProps<{ readonly defaults: SessionDefaults }>) {
	const { t } = useMessages(messages);
	return (
		<DefaultsForm
			done={t("next")}
			onDone={(defaults) => onReady({ defaults })}
			value={NEW_DEFAULTS}
			workspace={workspace}
		/>
	);
}

/** The Settings part: the defaults, shown to a reader (Read) and saved by a caller with Edit. */
export function DefaultsSettings({ workspace, ref }: ThingViewProps<typeof SessionDefaultsKind>) {
	const value = useWatch(withTicks(ref, "read")?.defaults);
	const edit = withTicks(ref, "edit");
	const action = useAction();
	const { t } = useMessages(messages);
	if (value === undefined) return null;
	return (
		<Stack gap="xSmall">
			<DefaultsForm
				done={edit === undefined ? undefined : t("save")}
				onDone={(defaults, saved) =>
					action.run(async (ctx) => {
						// `done` is given only with Edit.
						await edit!.set({ defaults }, ctx);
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
const OWN = "";

/** What the person changed: each field absent while untouched (the live value shows); a model `null` is chosen. */
type Edits = {
	readonly model?: ModelChoice | null;
	readonly machine?: string;
	readonly folder?: string;
	readonly shared?: boolean;
};

/**
 * What of `now` a save of `sent` didn't carry: each field the person changed again since (its edit no longer the one
 * sent, compared field by field), so an edit typed while the save was under way stays.
 */
function unsent(now: Edits, sent: Edits): Edits {
	return {
		...(now.model === sent.model ? {} : { model: now.model }),
		...(now.machine === sent.machine ? {} : { machine: now.machine }),
		...(now.folder === sent.folder ? {} : { folder: now.folder }),
		...(now.shared === sent.shared ? {} : { shared: now.shared }),
	};
}

/**
 * The form over the live `value` in `workspace`: `onDone` with the person's changes over `value` as it is then, once
 * the location is complete (a machine and a full path), and `saved` to call once they are stored (the fields that
 * save carried follow the value again; edits made since stay); read-only without `done`.
 */
function DefaultsForm({
	workspace,
	value,
	done,
	onDone,
}: {
	readonly workspace: string;
	readonly value: SessionDefaults;
	readonly done: string | undefined;
	readonly onDone: (defaults: SessionDefaults, saved: () => void) => void;
}) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const machines = useMachines(workspace);
	const [edits, setEdits] = useState<Edits>({});
	const edit = (changed: Edits) => setEdits((before) => ({ ...before, ...changed }));
	const model = edits.model === undefined ? value.model : edits.model;
	const machine = edits.machine ?? value.location?.machine ?? OWN;
	const folder = edits.folder ?? value.location?.folder ?? "";
	const shared = edits.shared ?? value.shared;
	const readOnly = done === undefined;
	// The machines the person may use here (the one chosen kept, so a saved choice still shows).
	const usable = (machines ?? []).filter(({ id, usable }) => usable || id === machine);
	const items = [{ value: OWN, label: t("ownFolder") }, ...usable.map(({ id, name }) => ({ value: id, label: name }))];
	const complete = machine === OWN || folder.startsWith("/");
	return (
		<form
			data-sessions-defaults
			onSubmit={(event) => {
				event.preventDefault();
				if (readOnly || !complete) return;
				// The location as the value has it unless the person changed its machine or folder.
				const moved = edits.machine !== undefined || edits.folder !== undefined;
				const location = !moved ? value.location : machine === OWN ? null : { machine, folder };
				onDone({ model, location, shared, opensWith: value.opensWith }, () =>
					setEdits((now) => unsent(now, edits)),
				);
			}}
		>
			<Stack gap="small">
				<Field.Root>
					<Field.Label>{t("model")}</Field.Label>
					<Stack align="center" direction="row" gap="xSmall" wrap="wrap">
						<ModelPicker
							models={models}
							onChange={readOnly ? undefined : (choice) => edit({ model: choice })}
							value={model}
						/>
						{readOnly || model === null ? null : (
							<Button
								data-sessions-no-model
								hierarchy="tertiary"
								onClick={() => edit({ model: null })}
								type="button"
							>
								{t("noModel")}
							</Button>
						)}
					</Stack>
				</Field.Root>
				<Dropdown.Root
					disabled={readOnly}
					items={items}
					onValueChange={(next: string | null) => edit({ machine: next ?? OWN })}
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
							onChange={(event) => edit({ folder: event.currentTarget.value })}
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
							onCheckedChange={(checked) => edit({ shared: checked })}
						>
							<Switch.Thumb />
						</Switch.Root>
					}
				>
					{t("shared")}
				</SelectionControlAndLabel>
				{readOnly ? null : (
					<Button data-sessions-defaults-done disabled={!complete} type="submit">
						{done}
					</Button>
				)}
			</Stack>
		</form>
	);
}
