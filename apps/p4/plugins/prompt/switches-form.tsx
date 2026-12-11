// What the Settings parts of the prompt plugin's kinds with a user and a project switch (skills, prompt templates)
// share: the switches as Read gives them (`useSwitches`), the make form (`SwitchesMake`: the kind's note and the two
// switches, starting from the thing it overrides when the sheet gives one, else both on; always ready) and the two
// switch rows (`SwitchRows`, project first, as the lists have them). Each kind names its texts and its data attributes
// (`SwitchesLook`).

import type { ThingId } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type ReadOf,
	RowList,
	RowNote,
	SwitchRow,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { SkillsKind, SkillsSwitches, TemplatesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** A kind with the two switches. */
type SwitchesKind = typeof SkillsKind | typeof TemplatesKind;

/** A thing's two switches (`SkillsSwitches`, `TemplatesSwitches`: the same shape). */
type Switches = SkillsSwitches;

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

/** The two switches, as Read gives them; `undefined` until both are in. */
export function useSwitches(read: ReadOf<SwitchesKind> | undefined): Switches | undefined {
	const user = useWatch(read?.user);
	const project = useWatch(read?.project);
	return user === undefined || project === undefined ? undefined : { user, project };
}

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
	const { start } = useOverriddenStart<SwitchesKind, Switches>(
		props.kind,
		props.workspace,
		thing,
		useSwitches,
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
