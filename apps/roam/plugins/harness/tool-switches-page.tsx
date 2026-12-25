// Tool switches (target §18, §20 "Override here"). Settings and Make share the note and groups of rows,
// with Agents in here can change this (`manage`) last. Each Settings switch saves independently. Make
// collects all choices in a draft and submits them together.

import { Stack } from "@earendil-works/elanor-react";
import type { AnyKind, Context, FacetSelf, MessageData, ThingId } from "@earendil-works/pi-roam/v1";
import {
	type CheckRow,
	ErrorLine,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessageText,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, Fragment, useState } from "react";
import { ManageRow } from "./manage-row.tsx";
import { messages } from "./messages.ts";
import { MANAGE } from "./tool-switches.ts";

/** A switch's row: what the tool does in a person's words, and a line under it where there is something to know. */
export type SwitchLabel = {
	readonly label: MessageData;
	readonly line?: MessageData;
	/** Start a named group here, in both Settings and Make. */
	readonly heading?: MessageData;
};

/**
 * What `switchesPage` takes: the kind's title and icon, its note above the switches (which tools these are), what
 * hiding it from above means, and its switches in order, each with its row's words.
 */
export type SwitchesPage<N extends string> = {
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly note: MessageData;
	readonly hiddenLine: MessageData;
	readonly switches: readonly N[];
	readonly labels: Readonly<Record<N, SwitchLabel>>;
	/** The row used to collect a selection for Make. */
	readonly makeRow?: typeof CheckRow;
	/** More of the Settings part, after the switches (what the kind keeps beside them for the place it is shown at). */
	readonly more?: ComponentType<ThingSettingsProps>;
};

/** Registers tool switches kind `Kind`'s page: configuration, no views, its make form and Settings part. */
export function switchesPage<N extends string>(self: FacetSelf, Kind: AnyKind, page: SwitchesPage<N>): void {
	const groups: Group[] = [];
	for (const name of page.switches) {
		const { heading, label, line } = page.labels[name];
		if (heading !== undefined || groups.length === 0) groups.push({ heading, rows: [] });
		groups.at(-1)!.rows.push({ name, label, line });
	}
	// On a grouped page the management switch applies to every group, not just the last one.
	if (groups.some((group) => group.heading !== undefined)) {
		groups.push({ heading: messages.message("switchesSelection"), rows: [] });
	}
	const words: Words = { note: page.note, groups };
	thingPage(self, Kind, {
		title: page.title,
		icon: page.icon,
		views: [],
		configuration: true,
		make: { component: (props: Props) => <SwitchesMake {...props} Kind={Kind} row={page.makeRow} words={words} /> },
		settings: {
			component: (props: ThingSettingsProps) => <SwitchesSettings {...props} more={page.more} words={words} />,
		},
		hiddenLine: page.hiddenLine,
	});
}

/** The page's words: the kind's note and a row per switch, in order. */
type Words = { readonly note: MessageData; readonly groups: readonly Group[] };
type Group = { readonly heading?: MessageData; readonly rows: Tool[] };
type Tool = { readonly name: string; readonly label: MessageData; readonly line?: MessageData };

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: string[] }>;

/** The rows and kind a make form draws. */
type Of = {
	readonly Kind: AnyKind;
	readonly words: Words;
	readonly row?: typeof CheckRow;
};

/** Nothing switched off: every tool on. */
const ALL_ON: readonly string[] = [];

/**
 * The make form: the switches starting from the thing it overrides when given (Override here: a place turning one more
 * tool off keeps the ones above off), else all on.
 */
function SwitchesMake({ overrides, ...props }: Props & Of) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/** What the form reads of the thing it overrides. */
const OFF = ["disabled"] as const;

/** The make form starting from `thing`'s switches, as `useOverriddenStart` keeps them. */
function FromThing({ thing, Kind, ...props }: Props & Of & { readonly thing: ThingId }) {
	// A kind `toolSwitches` declared has `disabled`, which TypeScript can't follow through a generic kind.
	const { start } = useOverriddenStart(
		Kind,
		props.workspace,
		thing,
		OFF as never,
		(data) => (data as { readonly disabled: readonly string[] }).disabled,
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} Kind={Kind} start={start} />;
}

/** The make form over the switches `start` (a Make request's suggestion first): each turn telling the frame. */
function MakeForm({
	blocked,
	onState,
	prefill,
	start,
	words,
	row,
}: Props & Of & { readonly start: readonly string[] }) {
	const text = useMessageText();
	const [off, setOff] = useState(prefill?.disabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...off] } }), [off]);
	return (
		<div data-switches-make>
			<RowNote>{text(words.note)}</RowNote>
			<Switches
				off={off}
				words={words}
				mode={{ kind: "draft", row, change: blocked ? undefined : (name, on) => setOff(switched(off, name, on)) }}
			/>
		</div>
	);
}

/**
 * The Settings part: the switches, shown to a reader (Read) and switched by a caller with Edit, unless the screen
 * showing them writes elsewhere (`readOnly`: shown from above); then the page's `more`.
 */
function SwitchesSettings({
	more: More,
	words,
	...props
}: ThingSettingsProps & { readonly words: Words; readonly more: ComponentType<ThingSettingsProps> | undefined }) {
	const { held, readOnly } = props;
	// A kind `toolSwitches` declared gives `disabled` with Read and `switchTool` with Edit, which TypeScript can't
	// follow through a generic kind.
	const can = held.can as {
		readonly read?: { readonly disabled: Parameters<typeof useWatch<readonly string[]>>[0] };
		readonly edit?: { switchTool(args: { tool: string; on: boolean }, ctx: Context): Promise<unknown> };
	};
	const off = useWatch(can.read?.disabled);
	const edit = readOnly ? undefined : can.edit;
	const text = useMessageText();
	if (off === undefined) return null;
	return (
		<Stack data-switches-settings gap="xxSmall">
			<RowNote>{text(words.note)}</RowNote>
			<Switches off={off} words={words} mode={{ kind: "live", held, save: edit?.switchTool }} />
			{More === undefined ? null : <More {...props} />}
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly string[], tool: string, on: boolean): string[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** Make edits a local draft until submission. Settings saves each row immediately unless shown read-only. */
type Mode =
	| {
			readonly kind: "draft";
			readonly row?: typeof CheckRow;
			readonly change: ((name: string, on: boolean) => void) | undefined;
	  }
	| {
			readonly kind: "live";
			readonly held: ThingSettingsProps["held"];
			readonly save: ((args: { tool: string; on: boolean }, ctx: Context) => Promise<unknown>) | undefined;
	  };

/** Group the same rows in both forms, with the management choice last. */
function Switches({
	off,
	words,
	mode,
}: {
	readonly off: readonly string[];
	readonly words: Words;
	readonly mode: Mode;
}) {
	const text = useMessageText();
	return words.groups.map(({ heading, rows }, index) => (
		<Fragment key={rows[0]?.name ?? MANAGE}>
			{heading === undefined ? null : <RowHeading>{text(heading)}</RowHeading>}
			<RowList data={{ "data-switches": "" }}>
				{rows.map((tool) => (
					<Choice key={tool.name} mode={mode} off={off} tool={tool} />
				))}
				{index === words.groups.length - 1 ? <Choice mode={mode} off={off} /> : null}
			</RowList>
		</Fragment>
	));
}

/** A live call belongs to one row: only that switch waits, and its refusal appears below it until retry. */
function Choice({ off, mode, tool }: { readonly off: readonly string[]; readonly mode: Mode; readonly tool?: Tool }) {
	const text = useMessageText();
	const action = useAction(mode.kind === "live" ? mode.held : undefined);
	const name = tool?.name ?? MANAGE;
	const Row = mode.kind === "draft" ? (mode.row ?? SwitchRow) : SwitchRow;
	let onChange: ((on: boolean) => void) | undefined;
	if (mode.kind === "draft") {
		const { change } = mode;
		if (change !== undefined) onChange = (on) => change(name, on);
	} else {
		const { save } = mode;
		if (save !== undefined) onChange = (on) => action.run((ctx) => save({ tool: name, on }, ctx));
	}
	return (
		<>
			{tool === undefined ? (
				<ManageRow row={Row} off={off} onSwitch={action.pending ? undefined : onChange} />
			) : (
				<Row
					checked={!off.includes(name)}
					disabled={action.pending}
					data={{ "data-switch": name }}
					description={tool.line === undefined ? undefined : text(tool.line)}
					label={text(tool.label)}
					onChange={onChange}
				/>
			)}
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}
