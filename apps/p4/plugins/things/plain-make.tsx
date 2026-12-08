// A plain workspace's make form (`PlainMake`, target §8, §18; `MakeProps`): the sheet's name field, Private (people
// from above never see it: one commit), and "Start with", one checkbox per starter kind (`starterKinds`: what
// `Recommended` names for a plain workspace without a make form of its own, people-makeable), unticked at first; each
// ticked one becomes a starter thing named by its kind's title, made in the make's one commit (a refusal makes
// nothing). One column, desktop and phone alike.

import { Button, Checkbox, Fieldset, SelectionControlAndLabel, Stack } from "@earendil-works/elanor-react";
import { type KindName, Plain, type StarterThing } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	PrivateChoice,
	useDrawingApp,
	useHeld,
	useMessages,
	useRegistry,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ThingKindsView } from "./kinds-view.ts";
import { useKindTitle } from "./offers-hold.tsx";
import { page } from "./page-messages.ts";
import { Recommended } from "./recommended.ts";
import { starterKinds } from "./starter-kinds.ts";
import { ThingPages } from "./thing-page.ts";

/** The make form (see the file's head). */
export function PlainMake({ name, submit, blocked, onReady }: MakeProps<{ readonly private?: boolean }>) {
	const { t } = useMessages(page);
	const places = useRegistry(Recommended);
	const app = useDrawingApp();
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const pages = useRegistry(ThingPages);
	const titleOf = useKindTitle();
	const [priv, setPrivate] = useState(false);
	const [ticked, setTicked] = useState<readonly KindName[]>([]);
	const offered =
		places === undefined || kinds === undefined
			? []
			: starterKinds(places, Plain.name, app, kinds, (kind) => pages?.get(kind)?.value.Make !== undefined);
	return (
		<form
			data-things-plain-make=""
			onSubmit={(event) => {
				event.preventDefault();
				if (blocked) return;
				// In the offered order, whatever order they were ticked in.
				const things: StarterThing[] = offered
					.filter((kind) => ticked.includes(kind))
					.map((kind) => ({ kind, name: titleOf(kind), input: {} }));
				onReady(priv ? { private: true } : {}, things);
			}}
		>
			<Stack gap="small">
				{name}
				<PrivateChoice checked={priv} onChange={setPrivate} />
				{offered.length === 0 ? null : (
					<Fieldset.Root>
						<Fieldset.Legend>{t("startWith")}</Fieldset.Legend>
						<Stack gap="xSmall">
							{offered.map((kind) => (
								<SelectionControlAndLabel
									control={
										<Checkbox.Root
											checked={ticked.includes(kind)}
											data-things-starter={kind}
											onCheckedChange={(checked: boolean) =>
												setTicked(checked ? [...ticked, kind] : ticked.filter((each) => each !== kind))
											}
										>
											<Checkbox.Indicator />
										</Checkbox.Root>
									}
									key={kind}
								>
									{titleOf(kind)}
								</SelectionControlAndLabel>
							))}
						</Stack>
					</Fieldset.Root>
				)}
				<div>
					<Button data-things-plain-make-go="" disabled={blocked} type="submit">
						{submit}
					</Button>
				</div>
			</Stack>
		</form>
	);
}
