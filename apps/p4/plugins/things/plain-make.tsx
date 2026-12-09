// A plain workspace's make form (`PlainMake`, target §8, §18; `MakeProps`): rows: Private (people from above never see
// it: one commit), and "Start with", one checkbox row per starter kind (`starterKinds`: what `Recommended` names for a
// plain workspace without a make form of its own, people-makeable), unticked at first; each ticked one becomes a
// starter thing named by its kind's title, made in the make's one commit (a refusal makes nothing). Always ready: the
// frame's Make sends it. One column, desktop and phone alike.

import { type KindName, Plain, type StarterThing } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	PrivateChoice,
	useDrawingApp,
	useHeld,
	useMakeState,
	useMessages,
	useRegistry,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { ThingKindsView } from "./kinds-view.ts";
import { useKindIcon } from "./names.ts";
import { useKindTitle } from "./offers-hold.tsx";
import { page } from "./page-messages.ts";
import { Recommended } from "./recommended.ts";
import { CheckRow, RowHeading, RowList } from "./rows.tsx";
import { starterKinds } from "./starter-kinds.ts";
import { ThingPages } from "./thing-page.ts";

/** The make form (see the file's head). */
export function PlainMake({ onState }: MakeProps<{ readonly private?: boolean }>) {
	const { t } = useMessages(page);
	const places = useRegistry(Recommended);
	const app = useDrawingApp();
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const pages = useRegistry(ThingPages);
	const titleOf = useKindTitle();
	const icon = useKindIcon();
	const [priv, setPrivate] = useState(false);
	const [ticked, setTicked] = useState<readonly KindName[]>([]);
	const offered = useMemo(
		() =>
			places === undefined || kinds === undefined
				? []
				: starterKinds(places, Plain.name, app, kinds, (kind) => pages?.get(kind)?.value.Make !== undefined),
		[places, kinds, app, pages],
	);
	useMakeState(
		onState,
		() => ({
			kind: "ready",
			input: priv ? { private: true } : {},
			// In the offered order, whatever order they were ticked in, each named by its kind's title.
			things: offered
				.filter((kind) => ticked.includes(kind))
				.map((kind): StarterThing => ({ kind, name: titleOf(kind), input: {} })),
		}),
		[priv, ticked, offered, titleOf],
	);
	return (
		<div data-things-plain-make="">
			<RowList>
				<PrivateChoice checked={priv} onChange={setPrivate} />
			</RowList>
			{offered.length === 0 ? null : (
				<>
					<RowHeading>{t("startWith")}</RowHeading>
					<RowList>
						{offered.map((kind) => (
							<CheckRow
								checked={ticked.includes(kind)}
								data={{ "data-things-starter": kind }}
								Icon={icon(kind)}
								key={kind}
								label={titleOf(kind)}
								onChange={(checked) =>
									setTicked(checked ? [...ticked, kind] : ticked.filter((each) => each !== kind))
								}
							/>
						))}
					</RowList>
				</>
			)}
		</div>
	);
}
