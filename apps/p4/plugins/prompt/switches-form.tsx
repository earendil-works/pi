// What the Settings parts of the prompt plugin's kinds with a user and a project switch (skills, prompt templates)
// share: the members the switches are (`SWITCHES`, what their holds read), the make form (`SwitchesMake`: the kind's note and the two
// switches, starting from the thing it overrides when the sheet gives one, else both on; always ready) and the two
// switch rows (`SwitchRows`, project first, as the lists have them). Each kind names its texts and its data attributes
// (`SwitchesLook`).

import type { ThingId } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/p4/v1/web";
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

/** What a new thing starts with when it overrides none: both switches on. */
const ALL_ON: Switches = { user: true, project: true };

/** What the make form takes: the sheet's props, the kind and its look. */
type MakeFormProps = MakeProps<Switches> & { readonly kind: SwitchesKind; readonly look: SwitchesLook };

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
		SWITCHES,
		({ user, project }): Switches => ({ user, project }),
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ onState, start, look }: MakeFormProps & { readonly start: Switches }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(start);
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div {...{ [`data-${look.prefix}-make`]: "" }}>
			<RowNote>{t(look.note)}</RowNote>
			<SwitchRows look={look} onTurn={(name, on) => setShown({ ...shown, [name]: on })} values={shown} />
		</div>
	);
}

/** The switches: project first, as the lists have them. */
const NAMES = ["project", "user"] as const;

/** The two switch rows showing `values`; without `onTurn` they can't be turned. */
export function SwitchRows({
	look,
	values,
	onTurn,
	disabled = false,
}: {
	readonly look: SwitchesLook;
	readonly values: Switches;
	readonly onTurn: ((name: keyof Switches, on: boolean) => void) | undefined;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<RowList>
			{NAMES.map((name) => (
				<SwitchRow
					checked={values[name]}
					data={{ [`data-${look.prefix}-switch`]: name }}
					disabled={disabled}
					key={name}
					label={t(look.labels[name])}
					onChange={onTurn === undefined ? undefined : (on) => onTurn(name, on)}
				/>
			))}
		</RowList>
	);
}
