// A conversation's committed rows on the page, shared by every view building them at one detail level (the transcript
// and the steps view, both over the conversation's one model): one build per change of the items, the cards or the
// detail, over one row cache, however many views show the conversation.

import type { SessionId, TableItem } from "@earendil-works/p4/v1";
import type { TranscriptItem } from "@earendil-works/p4/v1/web";
import { resultPlacement, standaloneTools } from "./cards.ts";
import type { ToolCardEntry } from "./contract.web.ts";
import type { ConversationModel } from "./conversation-model.ts";
import type { Detail } from "./detail.ts";
import { RowCache } from "./row-cache.ts";
import { CallCache, committedRows, type Row } from "./rows.ts";

/** What one detail level's rows were last built from, the rows, and the caches they are kept in. */
type Built = {
	readonly items: readonly TranscriptItem[];
	readonly cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined;
	readonly session: SessionId;
	readonly rows: readonly Row[];
	readonly caches: { readonly rows: RowCache<Row>; readonly calls: CallCache };
};

/** Each model's last builds, by detail level: gone with the model. */
const builds = new WeakMap<ConversationModel, Map<Detail, Built>>();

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
): readonly Row[] {
	let byDetail = builds.get(model);
	if (byDetail === undefined) {
		byDetail = new Map();
		builds.set(model, byDetail);
	}
	const last = byDetail.get(detail);
	if (last !== undefined && last.items === items && last.cards === cards && last.session === session) return last.rows;
	const caches = last?.caches ?? { rows: new RowCache<Row>(), calls: new CallCache() };
	const rows = committedRows(
		items,
		caches.rows,
		caches.calls,
		standaloneTools(cards),
		resultPlacement(cards, session),
		detail,
	);
	byDetail.set(detail, { items, cards, session, rows, caches });
	return rows;
}
