// The context tools' Settings part and make form (target §18, §20 "Override here"): one switch per tool, the harness's
// "Agents pick their own tools" (`manage`), then a search's default hit count. A flip or a pick changes only its
// own field in its value's transaction, so another person's change meanwhile stays. One column, desktop and phone alike.

import { Dropdown, Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import { MANAGE } from "@earendil-works/p4/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	usePopup,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ManageRow } from "@earendil-works/p4/v1/web/harness";
import { useId, useState } from "react";
import {
	CONTEXT_TOOLS,
	type ContextSwitch,
	type ContextTool,
	ContextToolsKind,
	DEFAULT_SEARCH_LIMIT,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** Each tool's label, by its name. */
const LABELS = { search: "toolSearch", read: "toolRead", handoff: "toolHandoff" } as const satisfies Record<
	ContextTool,
	string
>;

/** The search hit counts offered. */
const LIMITS: readonly number[] = [5, 10, 20];

/** The switches and values, as the form edits them. */
type Fields = { readonly disabled: readonly ContextSwitch[]; readonly searchLimit: number };

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: ContextSwitch[]; readonly searchLimit: number }>;

/** The kind's first values: every switch on, the default hit count. */
const FIRST: Fields = { disabled: [], searchLimit: DEFAULT_SEARCH_LIMIT };

/** What the form starts from of the context tools it overrides. */
const READ = ["disabled", "searchLimit"] as const;

/** The make form: starting from the context tools it overrides when given (Override here), else the first values. */
export function ContextToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <FromThing {...props} thing={overrides} />;
}

/** The make form starting from `thing`'s fields, as `useOverriddenStart` keeps them. */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		ContextToolsKind,
		props.workspace,
		thing,
		READ,
		(data): Fields => ({ disabled: data.disabled, searchLimit: data.searchLimit }),
		FIRST,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over `start`, each change telling the frame. */
function MakeForm({ blocked, onState, prefill, start }: Props & { readonly start: Fields }) {
	const [fields, setFields] = useState<Fields>({ ...start, ...prefill });
	useMakeState(
		onState,
		() => ({ kind: "ready", input: { disabled: [...fields.disabled], searchLimit: fields.searchLimit } }),
		[fields],
	);
	return (
		<ContextRows
			fields={fields}
			pending={blocked}
			onLimit={(searchLimit) => setFields({ ...fields, searchLimit })}
			onSwitch={(tool, on) => setFields({ ...fields, disabled: switched(fields.disabled, tool, on) })}
			row={CheckRow}
		/>
	);
}

/** The Settings part: shown to a reader (Read), changed by a caller with Edit unless the screen shows it from above. */
export function ContextToolsSettings({ held, readOnly }: ThingSettingsProps<typeof ContextToolsKind>) {
	const disabled = useWatch(held.can.read?.disabled);
	const searchLimit = useWatch(held.can.read?.searchLimit);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	if (disabled === undefined || searchLimit === undefined) return null;
	// One change at a time on this page; each changes only its own field in its value's transaction.
	return (
		<Stack aria-busy={action.pending} data-context-settings gap="xxSmall">
			<ContextRows
				fields={{ disabled, searchLimit }}
				error={action.error}
				pending={action.pending}
				onLimit={
					edit === undefined
						? undefined
						: (limit) => action.run((ctx) => edit.configure({ searchLimit: limit }, ctx))
				}
				onSwitch={
					edit === undefined ? undefined : (tool, on) => action.run((ctx) => edit.switchTool({ tool, on }, ctx))
				}
			/>
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly ContextSwitch[], tool: ContextSwitch, on: boolean): ContextSwitch[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** The note, one switch row per tool the kind knows, `manage` and the hit count; read only without the handlers. */
function ContextRows({
	fields,
	error,
	onSwitch,
	onLimit,
	pending,
	row: Row = SwitchRow,
}: {
	readonly fields: Fields;
	readonly error?: string;
	readonly onSwitch: ((tool: ContextSwitch, on: boolean) => void) | undefined;
	readonly onLimit: ((limit: number) => void) | undefined;
	readonly pending: boolean;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	const label = t("searchLimit");
	return (
		<>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList data={{ "data-context-switches": "" }}>
				{CONTEXT_TOOLS.map((tool) => (
					<Row
						checked={!fields.disabled.includes(tool)}
						data={{ "data-context-switch": tool }}
						description={tool === "handoff" ? t("toolHandoffLine") : undefined}
						key={tool}
						label={t(LABELS[tool])}
						onChange={pending || onSwitch === undefined ? undefined : (on) => onSwitch(tool, on)}
					/>
				))}
				<ManageRow
					row={Row}
					off={fields.disabled}
					onSwitch={pending || onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)}
				/>
				<ValueRow
					data={{ "data-context-search-limit": "" }}
					label={
						onLimit === undefined ? (
							label
						) : (
							<label htmlFor={id} id={`${id}-label`}>
								{label}
							</label>
						)
					}
					value={onLimit === undefined ? t("hits", fields.searchLimit) : undefined}
					control={
						onLimit === undefined ? undefined : (
							<SearchPicker id={id} value={fields.searchLimit} onPick={onLimit} pending={pending} />
						)
					}
				/>
			</RowList>
			<ErrorLine text={error} />
			<RowNote>{t("searchLimitLine")}</RowNote>
		</>
	);
}

/** The search presets and current limit. A pending save keeps the trigger; losing Edit unmounts the picker. */
function SearchPicker({
	id,
	value,
	onPick,
	pending,
}: {
	readonly id: string;
	readonly value: number;
	readonly onPick: (limit: number) => void;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	// Another writer can remove the focused custom option. Dismiss the list and return focus to the trigger.
	const [openedAt, setOpenedAt] = useState(value);
	if (popup.open && openedAt !== value) popup.onOpenChange(false);
	// A custom count from an agent stays in the list, checked, until the person picks another.
	const limits = LIMITS.includes(value) ? LIMITS : [...LIMITS, value].sort((a, b) => a - b);
	const items = limits.map((limit) => ({ value: limit, label: t("hits", limit) }));
	return (
		<Dropdown.Root<number>
			items={items}
			onOpenChange={(open) => {
				if (open) setOpenedAt(value);
				popup.onOpenChange(open);
			}}
			onValueChange={(next) => {
				if (next !== null && next !== value) onPick(next);
			}}
			open={popup.open}
			readOnly={pending}
			value={value}
		>
			<Dropdown.Trigger aria-labelledby={`${id}-label ${id}-value`} id={id} variant="ghost">
				<Dropdown.Value id={`${id}-value`} />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner align="end">
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item data-pick-option={item.value} key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
