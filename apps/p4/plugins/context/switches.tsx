// The context tools' Settings part and make form (target §18, §20 "Override here"): one switch per tool, a search's
// default hit count, and last the harness's "Agents pick their own tools" (`manage`). A flip or a pick changes only its
// own field in its value's transaction, so another person's change meanwhile stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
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
	useWatch,
} from "@earendil-works/p4/v1/web";
import { LimitRow, ManageRow } from "@earendil-works/p4/v1/web/harness";
import { useState } from "react";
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
const LIMITS = [5, 10, 20] as const;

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
function MakeForm({ onState, start }: Props & { readonly start: Fields }) {
	const [fields, setFields] = useState(start);
	useMakeState(
		onState,
		() => ({ kind: "ready", input: { disabled: [...fields.disabled], searchLimit: fields.searchLimit } }),
		[fields],
	);
	return (
		<ContextRows
			fields={fields}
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
	const editing = edit === undefined || action.pending ? undefined : edit;
	return (
		<Stack aria-busy={action.pending} data-context-settings gap="xxSmall">
			<ContextRows
				fields={{ disabled, searchLimit }}
				onLimit={
					editing === undefined
						? undefined
						: (limit) => action.run((ctx) => editing.configure({ searchLimit: limit }, ctx))
				}
				onSwitch={
					editing === undefined
						? undefined
						: (tool, on) => action.run((ctx) => editing.switchTool({ tool, on }, ctx))
				}
			/>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly ContextSwitch[], tool: ContextSwitch, on: boolean): ContextSwitch[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** The note, one switch row per tool the kind knows, the hit count and `manage`; read only without the handlers. */
function ContextRows({
	fields,
	onSwitch,
	onLimit,
	row: Row = SwitchRow,
}: {
	readonly fields: Fields;
	readonly onSwitch: ((tool: ContextSwitch, on: boolean) => void) | undefined;
	readonly onLimit: ((limit: number) => void) | undefined;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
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
						onChange={onSwitch === undefined ? undefined : (on) => onSwitch(tool, on)}
					/>
				))}
				<LimitRow
					data={{ "data-context-search-limit": "" }}
					description={t("searchLimitLine")}
					format={(count) => t("hits", count)}
					label={t("searchLimit")}
					onPick={onLimit}
					presets={LIMITS}
					value={fields.searchLimit}
				/>
				<ManageRow
					row={Row}
					off={fields.disabled}
					onSwitch={onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)}
				/>
			</RowList>
		</>
	);
}
