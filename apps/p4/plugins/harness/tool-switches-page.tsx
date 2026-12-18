// Tool switches on the page (`toolSwitches`, target §18, §20 "Override here"): a tool switches kind's page, its Settings
// part and its make form: one switch row per tool, named as the agents call it. A flip switches only its tool
// (`switchTool`), so another person's flip meanwhile stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { AnyKind, FacetSelf, MessageData, ThingId } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";
import { messages } from "./messages.ts";
import { MANAGE, switchOf } from "./tool-switches.ts";

/** What `switchesPage` takes: the kind's title and icon, and its tools' names in order (each its switch's row). */
export type SwitchesPage = {
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly tools: readonly string[];
};

/** Registers tool switches kind `Kind`'s page: configuration, no views, its make form and Settings part. */
export function switchesPage(self: FacetSelf, Kind: AnyKind, { title, icon, tools }: SwitchesPage): void {
	thingPage(self, Kind, {
		title,
		icon,
		views: [],
		configuration: true,
		make: { component: (props: Props) => <SwitchesMake {...props} Kind={Kind} tools={tools} /> },
		settings: {
			component: (props: ThingSettingsProps) => <SwitchesSettings {...props} tools={tools} />,
		},
		hiddenLine: messages.message("switchesHidden"),
	});
}

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: string[] }>;

/** The rows and kind a make form draws. */
type Of = { readonly Kind: AnyKind; readonly tools: readonly string[] };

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
function MakeForm({ onState, prefill, start, tools }: Props & Of & { readonly start: readonly string[] }) {
	const { t } = useMessages(messages);
	const [off, setOff] = useState(prefill?.disabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...off] } }), [off]);
	return (
		<div data-switches-make>
			<RowNote>{t("switchesNote")}</RowNote>
			<Switches off={off} onSwitch={(name, on) => setOff(switched(off, name, on))} tools={tools} />
		</div>
	);
}

/**
 * The Settings part: the switches, shown to a reader (Read) and switched by a caller with Edit, unless the screen
 * showing them writes elsewhere (`readOnly`: shown from above).
 */
function SwitchesSettings({ held, readOnly, tools }: ThingSettingsProps & { readonly tools: readonly string[] }) {
	// A kind `toolSwitches` declared gives `disabled` with Read and `switchTool` with Edit, which TypeScript can't
	// follow through a generic kind.
	const can = held.can as {
		readonly read?: { readonly disabled: Parameters<typeof useWatch<readonly string[]>>[0] };
		readonly edit?: { switchTool(args: { tool: string; on: boolean }, ctx: never): Promise<unknown> };
	};
	const off = useWatch(can.read?.disabled);
	const edit = readOnly ? undefined : can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	if (off === undefined) return null;
	return (
		<Stack aria-busy={action.pending} data-switches-settings gap="xxSmall">
			<RowNote>{t("switchesNote")}</RowNote>
			<Switches
				off={off}
				// One flip at a time on this page; each flips only its own tool in the store's commit (`switchTool`).
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (name, on) => action.run((ctx) => edit.switchTool({ tool: name, on }, ctx as never))
				}
				tools={tools}
			/>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly string[], tool: string, on: boolean): string[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/**
 * One switch row per tool, labelled with its name as the agents call it, on unless its switch (the name's last part)
 * is in `off`, then `manage`'s; read-only without `onSwitch`.
 */
function Switches({
	off,
	onSwitch,
	tools,
}: {
	readonly off: readonly string[];
	readonly onSwitch: ((name: string, on: boolean) => void) | undefined;
	readonly tools: readonly string[];
}) {
	const { t } = useMessages(messages);
	return (
		<RowList data={{ "data-switches": "" }}>
			{tools.map((tool) => {
				const name = switchOf(tool);
				return (
					<SwitchRow
						checked={!off.includes(name)}
						data={{ "data-switch": name }}
						key={name}
						label={tool}
						onChange={onSwitch === undefined ? undefined : (on) => onSwitch(name, on)}
					/>
				);
			})}
			<SwitchRow
				checked={!off.includes(MANAGE)}
				data={{ "data-switch": MANAGE }}
				description={t("switchesManageLine")}
				label={t("switchesManage")}
				onChange={onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)}
			/>
		</RowList>
	);
}
