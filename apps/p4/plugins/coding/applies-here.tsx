// Applies here, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens", rules 1, 2, 3 and 5):
// one entry for each kind that stacks `nearest` (session defaults, coding tools, subagents...) and either applies at
// the level or may be made there. What applies is the last row of its kind not hidden there (nearest last, target §14),
// shown with where it comes from and its kind's Settings part, read-only when it comes from above (it is edited on its
// own level's screen). A kind the reader may make here with none applying (none made yet, or the one above hidden
// here) says so, with Override here. "Override here" (none here, the kind in `makes`) opens the add dialog narrowed to
// the kind: its own make step, which for session defaults starts from the values above, so the made thing carries all
// of them; the store keeps one per workspace, so two pages racing make one. "Use inherited" (one here, not fixed, Link
// here) unlinks it.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import {
	type KindName,
	type Makes,
	mayMake,
	type ThingListRow,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	AddThing,
	compareNames,
	FromLabel,
	ThingPart,
	useAction,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** One `override` kind at the level, and what applies there (none: nothing does). */
type Entry = { readonly kind: KindName; readonly row: ThingListRow | undefined };

/**
 * Each `override` kind that applies at the level or may be made there, by the kind's title (as its heading
 * reads); the entries are computed once per input, and their few titles sorted as the section renders, which is only
 * when its inputs change.
 */
export function AppliesHere({ level, rows, kinds, makes, ws }: LevelThings) {
	const { t } = useMessages(messages);
	const names = useNames();
	const entries = useMemo(
		() => (rows === undefined || kinds === undefined ? undefined : entriesOf(rows, kinds, makes)),
		[rows, kinds, makes],
	);
	if (entries === undefined) return null;
	if (entries.length === 0) return <Text>{t("nothingApplies")}</Text>;
	return entries
		.map((entry) => ({ entry, title: { kind: entry.kind, name: names.kind(entry.kind) } }))
		.sort((a, b) => compareNames(a.title, b.title))
		.map(({ entry }) => <Applied entry={entry} key={entry.kind} level={level} makes={makes} ws={ws} />);
}

/**
 * The entries: the last row not hidden of each `override` kind among `rows` (nearest last), and each
 * `override` kind in `makes` with none (the page sorts them by the kinds' titles).
 */
function entriesOf(
	rows: readonly ThingListRow[],
	kinds: NonNullable<LevelThings["kinds"]>,
	makes: Makes | undefined,
): readonly Entry[] {
	const nearest = new Map<KindName, ThingListRow | undefined>();
	for (const row of rows) if (!row.hidden && kinds[row.kind]?.override === true) nearest.set(row.kind, row);
	for (const kind of makes ?? [])
		if (kinds[kind]?.override === true && !nearest.has(kind)) nearest.set(kind, undefined);
	return [...nearest].map(([kind, row]) => ({ kind, row }));
}

/** One kind's entry: what applies (with its Settings part) or that none does, then Override here or Use inherited. */
function Applied({
	level,
	entry,
	makes,
	ws,
}: {
	readonly level: WorkspaceId;
	readonly entry: Entry;
	readonly makes: Makes | undefined;
	readonly ws: LevelThings["ws"];
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const action = useAction();
	const [overriding, setOverriding] = useState(false);
	const { kind, row } = entry;
	const here = row !== undefined && row.from === null;
	const override = !here && makes !== undefined && mayMake(makes, { name: kind });
	// "Use inherited": the one here is deleted (removing is deleting), so the one from above applies again.
	const move = here && !row.fixed && ws !== undefined ? withTicks(ws, "move") : undefined;
	return (
		<Stack
			data-coding-applies={kind}
			data-coding-applies-from={row === undefined ? "none" : here ? "here" : "above"}
			data-coding-applies-thing={row?.thing}
			gap="xSmall"
		>
			<Heading level={4}>{names.kind(kind)}</Heading>
			{row === undefined ? (
				<Text data-coding-none-applies="">{t("noneApplies")}</Text>
			) : (
				<>
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						<Text>{names.thing(row.kind, row.name)}</Text>
						<FromLabel from={row.from} />
					</Stack>
					<ThingPart part="Settings" readOnly={!here} thing={row.thing} workspace={level} />
				</>
			)}
			<Stack direction="row" gap="small" wrap="wrap">
				{override ? (
					<Button data-coding-override={kind} hierarchy="secondary" onClick={() => setOverriding(true)}>
						{t("overrideHere")}
					</Button>
				) : null}
				{move === undefined || row === undefined ? null : (
					<Button
						data-coding-use-inherited={kind}
						disabled={action.pending}
						hierarchy="secondary"
						onClick={() => action.run((ctx) => move.removeThing({ thing: row.thing }, ctx))}
					>
						{t("useInherited")}
					</Button>
				)}
			</Stack>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
			{overriding ? (
				<AddThing
					kind={{ kind: "thing", name: kind }}
					onAdded={() => setOverriding(false)}
					onClose={() => setOverriding(false)}
					workspace={level}
				/>
			) : null}
		</Stack>
	);
}
