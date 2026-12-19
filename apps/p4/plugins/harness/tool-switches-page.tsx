// Tool switches on the page (`toolSwitches`, target §18, §20 "Override here"): a tool switches kind's page, its Settings
// part and its make form, worded as the coding tools' are: the kind's note, one switch row per tool in plain words (a
// line under it where there is something to know), then Agents pick their own tools (`manage`). A flip switches only its tool
// (`switchTool`), so another person's flip meanwhile stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { AnyKind, FacetSelf, MessageData, ThingId } from "@earendil-works/p4/v1";
import {
	type CheckRow,
	ErrorLine,
	type MakeProps,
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
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";
import { ManageRow } from "./manage-row.tsx";
import { MANAGE } from "./tool-switches.ts";

/** A switch's row: what the tool does in a person's words, and a line under it where there is something to know. */
export type SwitchLabel = { readonly label: MessageData; readonly line?: MessageData };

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
};

/** Registers tool switches kind `Kind`'s page: configuration, no views, its make form and Settings part. */
export function switchesPage<N extends string>(self: FacetSelf, Kind: AnyKind, page: SwitchesPage<N>): void {
	const words: Words = { note: page.note, rows: page.switches.map((name) => ({ name, ...page.labels[name] })) };
	thingPage(self, Kind, {
		title: page.title,
		icon: page.icon,
		views: [],
		configuration: true,
		make: { component: (props: Props) => <SwitchesMake {...props} Kind={Kind} row={page.makeRow} words={words} /> },
		settings: {
			component: (props: ThingSettingsProps) => <SwitchesSettings {...props} words={words} />,
		},
		hiddenLine: page.hiddenLine,
	});
}

/** The page's words: the kind's note and a row per switch, in order. */
type Words = { readonly note: MessageData; readonly rows: readonly ({ readonly name: string } & SwitchLabel)[] };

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
function MakeForm({ onState, prefill, start, words, row }: Props & Of & { readonly start: readonly string[] }) {
	const text = useMessageText();
	const [off, setOff] = useState(prefill?.disabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...off] } }), [off]);
	return (
		<div data-switches-make>
			<RowNote>{text(words.note)}</RowNote>
			<Switches off={off} onSwitch={(name, on) => setOff(switched(off, name, on))} words={words} row={row} />
		</div>
	);
}

/**
 * The Settings part: the switches, shown to a reader (Read) and switched by a caller with Edit, unless the screen
 * showing them writes elsewhere (`readOnly`: shown from above).
 */
function SwitchesSettings({ held, readOnly, words }: ThingSettingsProps & { readonly words: Words }) {
	// A kind `toolSwitches` declared gives `disabled` with Read and `switchTool` with Edit, which TypeScript can't
	// follow through a generic kind.
	const can = held.can as {
		readonly read?: { readonly disabled: Parameters<typeof useWatch<readonly string[]>>[0] };
		readonly edit?: { switchTool(args: { tool: string; on: boolean }, ctx: never): Promise<unknown> };
	};
	const off = useWatch(can.read?.disabled);
	const edit = readOnly ? undefined : can.edit;
	const action = useAction(held);
	const text = useMessageText();
	if (off === undefined) return null;
	return (
		<Stack aria-busy={action.pending} data-switches-settings gap="xxSmall">
			<RowNote>{text(words.note)}</RowNote>
			<Switches
				off={off}
				// One flip at a time on this page; each flips only its own tool in the store's commit (`switchTool`).
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (name, on) => action.run((ctx) => edit.switchTool({ tool: name, on }, ctx as never))
				}
				words={words}
			/>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly string[], tool: string, on: boolean): string[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** One switch row per tool in the page's words, on unless its switch is in `off`, then `manage`'s; read-only without `onSwitch`. */
function Switches({
	off,
	onSwitch,
	words,
	row: Row = SwitchRow,
}: {
	readonly off: readonly string[];
	readonly onSwitch: ((name: string, on: boolean) => void) | undefined;
	readonly words: Words;
	readonly row?: typeof CheckRow;
}) {
	const text = useMessageText();
	return (
		<RowList data={{ "data-switches": "" }}>
			{words.rows.map(({ name, label, line }) => (
				<Row
					checked={!off.includes(name)}
					data={{ "data-switch": name }}
					description={line === undefined ? undefined : text(line)}
					key={name}
					label={text(label)}
					onChange={onSwitch === undefined ? undefined : (on) => onSwitch(name, on)}
				/>
			))}
			<ManageRow row={Row} off={off} onSwitch={onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)} />
		</RowList>
	);
}
