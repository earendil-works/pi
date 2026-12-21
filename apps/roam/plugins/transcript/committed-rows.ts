// A conversation's committed rows on the page, shared by every view building them at one detail level.
// One build per change of the items, the cards or the detail, over one row cache, however many views show it.

import type { EntryId } from "@earendil-works/pi-durable";
import type { SessionId, TableItem } from "@earendil-works/pi-roam/v1";
import type { TranscriptItem } from "@earendil-works/pi-roam/v1/web";
import { resultPlacement, standaloneTools } from "./cards.ts";
import type { ToolCardEntry } from "./contract.web.ts";
import type { ConversationModel } from "./conversation-model.ts";
import { type Detail, groupsNotes } from "./detail.ts";
import { RowCache } from "./row-cache.ts";
import { CallCache, committedRows, type Row } from "./rows.ts";

/**
 * What one detail level's rows were last built from, the rows, and the caches they are kept in. The cards are held
 * weakly: a level not shown now would keep the tool cards of its last build (other plugins' code) for the
 * conversation's life; a collected map is none the registry has now, so it compares unequal.
 */
type Built = {
	readonly items: readonly TranscriptItem[];
	readonly cards: WeakRef<ReadonlyMap<string, TableItem<ToolCardEntry>>> | undefined;
	readonly session: SessionId;
	readonly revealEntry: EntryId | undefined;
	readonly rows: readonly Row[];
	readonly caches: { readonly rows: RowCache<Row>; readonly calls: CallCache };
};

type RowBuilds = { standard?: Built; revealed?: Built };

/** Each model's last builds, by detail level. The Steps view shares the standard rows. */
const builds = new WeakMap<ConversationModel, Map<Detail, RowBuilds>>();

/**
 * `model`'s committed rows of `items` at `detail`, with `cards`' standalone tools and result placements (`session`'s):
 * the last build's rows while all of them are the same, else built again over the level's row cache.
 */
export function sharedRows(
	model: ConversationModel,
	items: readonly TranscriptItem[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	session: SessionId,
	detail: Detail,
	revealEntry?: EntryId,
): readonly Row[] {
	const target = groupsNotes(detail) ? revealEntry : undefined;
	const variant = target === undefined ? "standard" : "revealed";
	let byDetail = builds.get(model);
	if (byDetail === undefined) {
		byDetail = new Map();
		builds.set(model, byDetail);
	}
	let variants = byDetail.get(detail);
	if (variants === undefined) {
		variants = {};
		byDetail.set(detail, variants);
	}
	const last = variants[variant];
	if (
		last !== undefined &&
		last.items === items &&
		sameCards(last.cards, cards) &&
		last.session === session &&
		last.revealEntry === target
	)
		return last.rows;
	const caches = last?.caches ?? { rows: new RowCache<Row>(), calls: new CallCache() };
	const rows = committedRows(
		items,
		caches.rows,
		caches.calls,
		standaloneTools(cards),
		resultPlacement(cards, session),
		detail,
		target,
	);
	variants[variant] = {
		items,
		cards: cards === undefined ? undefined : new WeakRef(cards),
		session,
		revealEntry: target,
		rows,
		caches,
	};
	return rows;
}

/** Whether `kept` (a build's cards, held weakly) is `cards`: none both, or the same map, not collected since. */
function sameCards(kept: Built["cards"], cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined): boolean {
	return cards === undefined ? kept === undefined : kept?.deref() === cards;
}
