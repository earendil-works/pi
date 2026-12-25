// Source rows for AGENTS.md files, skills and prompt templates, and the two project/user kinds' shared make form.

import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import type { ManageOff } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	type Owned,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { ManageDraft } from "@earendil-works/pi-roam/v1/web/harness";
import { useState } from "react";
import type { SkillsKind, TemplatesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Switches } from "./offered.ts";

/** A kind with the two switches. */
type SwitchesKind = typeof SkillsKind | typeof TemplatesKind;

/** A kind's texts and the prefix of its data attributes (`data-<prefix>-switch`, `data-<prefix>-make`). */
export type SwitchesLook = {
	readonly prefix: "skills" | "templates";
	/** What the kind does, over its switches. */
	readonly note: "skillsNote" | "templatesNote";
	/** Each switch's label. */
	readonly labels: {
		readonly user: "user" | "templatesUser";
		readonly project: "project" | "templatesProject";
	};
};

/** The two switches: what a hold of either kind reads to show them (its `held.data`, one object per answer). */
export const SWITCHES = ["user", "project"] as const;

/** What the make form reads of the thing it overrides. */
const MAKE_READ = [...SWITCHES, "disabled"] as const;

/** What a new thing starts with when it overrides none: both switches on. */
const ALL_ON = { user: true, project: true, disabled: [] as ManageOff };

/** What the make form hands over: the switches, and whether agents in the place can change them (`MANAGED`). */
type MakeInput = Switches & { readonly disabled?: ManageOff | undefined };

/** What the make form takes: the sheet's props, the kind and its look. */
type MakeFormProps = MakeProps<MakeInput> & {
	readonly kind: SwitchesKind;
	readonly look: SwitchesLook;
};

/** The make form: the switches starting from the thing it overrides when given, else both on. */
export function SwitchesMake({ overrides, ...props }: MakeFormProps) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/** The make form starting from `thing`'s switches, as `useOverriddenStart` keeps them. */
function FromThing({ thing, ...props }: MakeFormProps & { readonly thing: ThingId }) {
	// Both kinds' contracts are one shape (Read gives `user` and `project`): held as the skills' for the types.
	const { start } = useOverriddenStart(
		props.kind as typeof SkillsKind,
		props.workspace,
		thing,
		MAKE_READ,
		({ user, project, disabled }) => ({ user, project, disabled }),
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ blocked, onState, start, look, prefill }: MakeFormProps & { readonly start: typeof ALL_ON }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(() => ({ ...start, ...prefill }));
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div {...{ [`data-${look.prefix}-make`]: "" }}>
			<RowNote>{t(look.note)}</RowNote>
			<SourceRows
				names={NAMES}
				prefix={look.prefix}
				label={(name) => t(look.labels[name])}
				values={shown}
				kind="draft"
				blocked={blocked}
				onTurn={(name, on) => setShown({ ...shown, [name]: on })}
			/>
			<ManageDraft
				blocked={blocked}
				off={shown.disabled ?? []}
				onChange={(disabled) => setShown({ ...shown, disabled })}
			/>
		</div>
	);
}

/** The switches: project first, as the lists have them. */
const NAMES = ["project", "user"] as const;

/** The two saved switches in project-first order, read only without Edit or when inherited. */
export function SwitchRows({
	look,
	values,
	held,
	set,
}: {
	readonly look: SwitchesLook;
	readonly values: Switches;
	readonly held: Owned;
	readonly set: ((change: Partial<Switches>, context: Context) => Promise<unknown>) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<SourceRows
			names={NAMES}
			prefix={look.prefix}
			label={(name) => t(look.labels[name])}
			values={values}
			kind="saved"
			held={held}
			save={set === undefined ? undefined : (name, on, ctx) => set({ [name]: on }, ctx)}
		/>
	);
}

type SourceProps<Name extends string> = {
	readonly names: readonly Name[];
	readonly prefix: string;
	readonly label: (name: Name) => string;
	readonly values: Readonly<Record<Name, boolean>>;
} & (
	| { readonly kind: "draft"; readonly blocked: boolean; readonly onTurn: (name: Name, on: boolean) => void }
	| {
			readonly kind: "saved";
			readonly held: Owned;
			readonly save: ((name: Name, on: boolean, context: Context) => Promise<unknown>) | undefined;
	  }
);

/** The same sources in Make and Settings: stage checkboxes until Make, or save each switch on its own. */
export function SourceRows<Name extends string>(props: SourceProps<Name>) {
	return (
		<RowList>
			{props.names.map((name) => {
				const row = {
					checked: props.values[name],
					data: { [`data-${props.prefix}-switch`]: name },
					label: props.label(name),
				};
				if (props.kind === "draft")
					return (
						<CheckRow {...row} key={name} disabled={props.blocked} onChange={(on) => props.onTurn(name, on)} />
					);
				const { held, save } = props;
				return (
					<SourceSwitch
						{...row}
						key={name}
						held={held}
						save={save === undefined ? undefined : (on, ctx) => save(name, on, ctx)}
					/>
				);
			})}
		</RowList>
	);
}

/** Each source saves one field. A pending change or refusal belongs to that row alone. */
function SourceSwitch({
	held,
	save,
	...row
}: {
	readonly held: Owned;
	readonly save: ((on: boolean, context: Context) => Promise<unknown>) | undefined;
	readonly label: string;
	readonly checked: boolean;
	readonly data: Record<`data-${string}`, string>;
}) {
	const action = useAction(held);
	return (
		<>
			<SwitchRow
				{...row}
				disabled={action.pending}
				onChange={save === undefined ? undefined : (on) => action.run((ctx) => save(on, ctx))}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}
