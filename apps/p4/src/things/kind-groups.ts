// How a place's things group by kind (target §18 `HereRows`, §20 "A place's Settings" and "The rail"): each kind its
// own group, or, for the kinds implementing an interface whose owner gives a heading (`interfaceHeading`), one group
// under that heading, as the add sheet groups them ("Model provider", "Machines"); the groups ordered `override` kinds
// first, then `onePerPlace` kinds, then the rest, each by title. Pure over plain data (`kindGrouping`, `groupRows`), so
// a place's Settings face and the coding rail's headless model group alike; `useKindGrouping` builds the page's
// grouping from its registries and the kinds' data.

import type { KindName, MessageData } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { type ComponentType, useMemo } from "react";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { useKindIcon, useNames } from "./names.ts";
import { useMessageText } from "./texts.ts";
import { type InterfaceHeading, useKindHeading } from "./thing-page.ts";

/** A group of things: one kind, or an interface under its heading; its key (the kind's or interface's name). */
export type KindGroup = {
	readonly kind: "kind" | "interface";
	readonly key: string;
	readonly title: string;
	readonly icon: ComponentType;
};

/** Each kind's group (the same object for a key while the grouping stays) and its rank (see `groupRows`). */
export type KindGrouping = {
	readonly groupOf: (kind: KindName) => KindGroup;
	/** 0 an `override` kind, 1 a `onePerPlace` kind, 2 any other. */
	readonly rankOf: (kind: KindName) => number;
};

/** A group with its rows, in their given order. */
export type GroupedRows<R> = { readonly group: KindGroup; readonly rows: readonly R[] };

/** What a grouping is made from: the kinds' data, each kind's interface heading, and how the page names kinds. */
export type KindGroupingInputs = {
	readonly kinds: Readonly<Record<string, KindView>>;
	readonly headingOf: (kind: KindName) => InterfaceHeading | undefined;
	readonly kindTitle: (kind: KindName) => string;
	readonly kindIcon: (kind: KindName) => ComponentType;
	readonly text: (message: MessageData) => string;
};

/** The grouping over `inputs` (see the file's head): its groups made once per key. */
export function kindGrouping(inputs: KindGroupingInputs): KindGrouping {
	const made = new Map<string, KindGroup>();
	return {
		groupOf: (kind) => {
			const heading = inputs.headingOf(kind);
			const key = heading === undefined ? kind : heading.interface.name;
			const known = made.get(key);
			if (known !== undefined) return known;
			const group: KindGroup =
				heading === undefined
					? { kind: "kind", key, title: inputs.kindTitle(kind), icon: inputs.kindIcon(kind) }
					: { kind: "interface", key, title: inputs.text(heading.title), icon: heading.icon };
			made.set(key, group);
			return group;
		},
		rankOf: (kind) => {
			const view = inputs.kinds[kind];
			return view?.override === true ? 0 : view?.onePerPlace === true ? 1 : 2;
		},
	};
}

/**
 * `rows` by their kind's group (`kindOf` names a row's kind), each group's rows in their given order: the groups by
 * the lowest rank of their rows' kinds, then by title.
 */
export function groupRows<R>(
	rows: readonly R[],
	kindOf: (row: R) => KindName,
	grouping: KindGrouping,
): readonly GroupedRows<R>[] {
	const groups = new Map<string, { group: KindGroup; rows: R[]; rank: number }>();
	for (const row of rows) {
		const kind = kindOf(row);
		const group = grouping.groupOf(kind);
		const rank = grouping.rankOf(kind);
		const at = groups.get(group.key);
		if (at === undefined) groups.set(group.key, { group, rows: [row], rank });
		else {
			at.rows.push(row);
			at.rank = Math.min(at.rank, rank);
		}
	}
	return [...groups.values()]
		.sort((a, b) => a.rank - b.rank || a.group.title.localeCompare(b.group.title))
		.map(({ group, rows: grouped }) => ({ group, rows: grouped }));
}

/**
 * The page's grouping (`kindGrouping` over the kinds' data, the interfaces' headings and the page's names): one
 * object while they and the language stay, `undefined` while the kinds' data loads.
 */
export function useKindGrouping(): KindGrouping | undefined {
	const hold = useHeld(ThingKindsView, {}, KINDS);
	const kinds = hold.kind === "ready" ? hold.held.data.kinds : undefined;
	const headingOf = useKindHeading();
	const names = useNames();
	const kindIcon = useKindIcon();
	const text = useMessageText();
	return useMemo(
		() =>
			kinds === undefined ? undefined : kindGrouping({ kinds, headingOf, kindTitle: names.kind, kindIcon, text }),
		[kinds, headingOf, names, kindIcon, text],
	);
}

/** What the grouping reads of the kinds' data. */
const KINDS = ["kinds"] as const;
