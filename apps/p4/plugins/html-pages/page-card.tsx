// The page tools' cards in the transcript: a script's `make`, `write` or `edit` shows as a row of its own after the
// script (`standalone`), drawing the version the call wrote inline in its sandboxed frame, sized to its content up to a
// bound, under the page's name, the version and Open: in the session area around the transcript where there is one
// (`useSessionSide`), else a link to the page (`useLinks`). The page is held as the reader from the session: a reader
// not let in on it sees the card's words alone. A card remembers the height its page last had, per version, for the
// page's host (`heightsOf`): one mounted again (scrolled back into view, its row drawn again) starts at it, so the
// transcript doesn't jump while the page loads.

import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import { agentTool, type JsonObject, type SessionId } from "@earendil-works/p4/v1";
import { useHost, useLinks, useMessages, useThing } from "@earendil-works/p4/v1/web";
import { type NestedCall, type ToolCard, useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useState } from "react";
import { HtmlPagesKind, type PageId } from "./contract.ts";
import { messages } from "./messages.ts";
import { PageFrame } from "./page-frame.tsx";
import styles from "./pages.module.css";

/** The tools' installed names, as a script's calls carry them. */
export const MAKE_TOOL = agentTool(HtmlPagesKind.name, "make");
export const WRITE_TOOL = agentTool(HtmlPagesKind.name, "write");
export const EDIT_TOOL = agentTool(HtmlPagesKind.name, "edit");

/** The make tool's card. */
export const MAKE_CARD: ToolCard = {
	describe: () => ({ label: { kind: "edit", verb: messages.message("cardMade") } }),
	running: () => ({ kind: "edit", verb: messages.message("cardMaking") }),
	summary: (count) => ({ message: messages.message("cardMadePages", count), count }),
	callDetail: ({ call }) => <Written call={call} />,
	standalone: true,
};

/** The write and edit tools' card. */
export const WRITE_CARD: ToolCard = {
	describe: () => ({ label: { kind: "edit", verb: messages.message("cardWrote") } }),
	running: () => ({ kind: "edit", verb: messages.message("cardWriting") }),
	summary: (count) => ({ message: messages.message("cardWrotePages", count), count }),
	callDetail: ({ call }) => <Written call={call} />,
	standalone: true,
};

/** A call's page and version once it is done: from its answer (`{ page?, version }`) and its arguments. */
function Written({ call }: { readonly call: NestedCall }) {
	if (call.status !== "done") return null;
	const answer = objectOf(call.output);
	const page = stringOf(answer?.page) ?? (call.args.kind === "object" ? stringOf(call.args.value.page) : undefined);
	const version = answer?.version;
	if (page === undefined || typeof version !== "number") return null;
	// A page's id as the call's answer or arguments named it: the tool's own schema checked it.
	return <Card page={page as PageId} session={call.session} version={version} />;
}

/** What a card reads of its page: its name. */
const CARD_READ = ["name"] as const;

/** The highest a card grows to; a taller page scrolls inside its frame. */
const CARD_MAX = 480;

/** The lowest a card shrinks to, while its page has not said its height yet and for an empty page. */
const CARD_MIN = 120;

/** A version of a page inline: its name, the version, Open, and the page in its frame at its content's height. */
function Card({
	session,
	page,
	version,
}: {
	readonly session: SessionId;
	readonly page: PageId;
	readonly version: number;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(HtmlPagesKind, session, page, CARD_READ);
	const heights = heightsOf(useHost());
	const [height, setHeight] = useState(() => heights.get(page)?.get(version) ?? CARD_MIN);
	const measured = useCallback(
		(next: number) => {
			setHeight(next);
			const versions = heights.get(page) ?? new Map<number, number>();
			versions.set(version, next);
			heights.set(page, versions);
		},
		[heights, page, version],
	);
	const side = useSessionSide();
	const links = useLinks();
	if (hold.kind !== "ready") return null;
	const read = hold.held.can.read;
	const href = side === undefined ? links.href({ kind: "thing", workspace: session, thing: page }) : undefined;
	return (
		<div className={styles.card} data-html-pages-card={page}>
			<div className={styles.cardBar}>
				<Text className={styles.cardName}>{hold.held.data.name}</Text>
				<Text>{t("version", version)}</Text>
				{href === undefined ? (
					<Button data-html-pages-open="" density="compact" hierarchy="secondary" onClick={() => side?.open(page)}>
						{t("open")}
					</Button>
				) : (
					<ButtonLink data-html-pages-open="" density="compact" hierarchy="secondary" href={href}>
						{t("open")}
					</ButtonLink>
				)}
			</div>
			{read === undefined ? null : (
				<div style={{ blockSize: `${Math.min(CARD_MAX, Math.max(CARD_MIN, height))}px` }}>
					<PageFrame className={styles.fill} onHeight={measured} read={read} version={version} />
				</div>
			)}
		</div>
	);
}

/** The heights cards measured, by page and version, for each page's host: they go with it (a sign-out, a reload). */
const remembered = new WeakMap<object, Map<PageId, Map<number, number>>>();

/** The heights the cards of `host`'s page measured (see `remembered`); exported for its test (it goes with its host). */
export function heightsOf(host: object): Map<PageId, Map<number, number>> {
	let heights = remembered.get(host);
	if (heights === undefined) {
		heights = new Map();
		remembered.set(host, heights);
	}
	return heights;
}

/** `text` read as a JSON object (a tool's answer: a trust boundary), else `undefined`. */
function objectOf(text: string | undefined): JsonObject | undefined {
	if (text === undefined) return undefined;
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as JsonObject) : undefined;
	} catch {
		// Cut short, or no JSON: nothing to read.
		return undefined;
	}
}

/** `value` when it is a text. */
function stringOf(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}
