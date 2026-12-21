// A committed summary or handoff note. Taken from the entries the transcript already holds (the page's model of the
// conversation, shared with it), so opening it from its marker asks the worker for nothing. Only an entry no model holds
// (a tab restored after a reload, an entry further back than the loaded pages) reads just that entry.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	type EntryRecord,
	ErrorLine,
	type Result,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { createContext, use, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import prose from "./answer-markdown.module.css";
import { InColumn } from "./column.tsx";
import { contextText } from "./content.ts";
import type { ContextSpot } from "./context-route.ts";
import styles from "./context-view.module.css";
import type { SidePartProps, SideTabNameProps } from "./contract.web.ts";
import type { ConversationModels } from "./conversation-model.ts";
import { messages } from "./messages.ts";

/** The entry kinds whose committed text a marker opens. */
export type ContextKind = "pi.compaction" | "pi.reset";
type Reader = Access<typeof AgentConversation, "read">;
type Answer = Exclude<Result<string | undefined>, { kind: "busy" }>;

/** Unlike tabTitle, tabName can translate the label. The session-wide entry id needs no read, even in a background tab. */
export function ContextTabName({
	value,
	onName,
	title,
}: SideTabNameProps<ContextSpot | undefined> & { readonly title: "summaryTab" | "handoffTab" }) {
	const { t } = useMessages(messages);
	const name = value === undefined ? undefined : t(title, value.entry);
	useEffect(() => onName(name), [name, onName]);
	return null;
}

/** The tab of the entry its address names. */
export function ContextView({
	session,
	route,
	kind,
	models,
}: SidePartProps<ContextSpot | undefined> & { readonly kind: ContextKind; readonly models: ConversationModels }) {
	const { t } = useMessages(messages);
	const spot = route.value;
	if (spot === undefined) return <Status text={t("messageUnavailable")} />;
	return <ContextNote session={session} spot={spot} kind={kind} models={models} />;
}

/**
 * The entry of `spot`: the tab's, and the phone's sheet's (`steps-sheet.tsx`). It reads only while it has Read on the
 * conversation `spot` names, which can be a subagent's.
 */
export function ContextNote({
	session,
	spot,
	kind,
	models,
}: {
	readonly session: SessionId;
	readonly spot: ContextSpot;
	readonly kind: ContextKind;
	readonly models: ConversationModels;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(AgentConversation, { session, conversation: spot.conversation }, []);
	switch (hold.kind) {
		case "loading":
			return <Status text={t("loading")} />;
		case "failed":
			return <Failed error={hold.error} />;
		case "unavailable":
			return <Status text={hold.why ?? t("denied")} />;
		case "ready": {
			const reader = hold.held.can.read;
			if (reader === undefined) return <Status text={t("denied")} />;
			return (
				<ContextEntry
					key={`${session}/${kind}/${spot.conversation}/${spot.entry}`}
					reader={reader}
					spot={spot}
					kind={kind}
					models={models}
				/>
			);
		}
	}
}

/**
 * One entry per mount: the one the conversation's model holds (the transcript's, under the same grant: the model is the
 * held reference's), else read once. Its model is only looked at, never followed: a tab starts no watch of its own.
 */
function ContextEntry(props: {
	readonly reader: Reader;
	readonly spot: ContextSpot;
	readonly kind: ContextKind;
	readonly models: ConversationModels;
}) {
	const { reader, spot, kind, models } = props;
	const model = models.of(reader);
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const held = useMemo(() => {
		const item = items.find((item) => item.kind === "entry" && item.entry.id === spot.entry);
		return item?.kind === "entry" ? item.entry : undefined;
	}, [items, spot.entry]);
	if (held === undefined) return <ReadEntry reader={reader} spot={spot} kind={kind} />;
	return <ContextText spot={spot} kind={kind} text={textOf(held, spot, kind)} />;
}

/** The entry's text when it is the marker's own: its kind, in the conversation the address names. */
function textOf(found: EntryRecord | undefined, spot: ContextSpot, kind: ContextKind): string | undefined {
	if (found?.id !== spot.entry || found.kind !== kind || conversationKey(found.conversationId) !== spot.conversation)
		return undefined;
	return contextText(found);
}

/** Reads just the entry no model holds. Never draws the previous grant's answer under a new grant. */
function ReadEntry({
	reader,
	spot,
	kind,
}: {
	readonly reader: Reader;
	readonly spot: ContextSpot;
	readonly kind: ContextKind;
}) {
	const { t } = useMessages(messages);
	const { overlap } = useAction(reader);
	const read = useEffectEvent(overlap);
	const [attempt, retry] = useState(0);
	const request = useMemo(() => ({ reader, attempt }), [reader, attempt]);
	const [loaded, setLoaded] = useState<{ readonly request: typeof request; readonly answer: Answer }>();
	const { conversation, entry } = spot;
	useEffect(() => {
		let current = true;
		void read(async (ctx) => {
			const page = await request.reader.entries({ minEntry: entry, maxEntry: entry, limit: 1 }, ctx);
			// SAFETY: AgentConversation.entries returns Durable entries with image references. We read only text.
			return textOf(page.items[0] as EntryRecord | undefined, { conversation, entry }, kind);
		}).then((answer) => {
			if (current) setLoaded({ request, answer });
		});
		return () => {
			current = false;
		};
	}, [request, entry, conversation, kind]);
	if (loaded?.request !== request) return <Status text={t("loading")} />;
	const { answer } = loaded;
	if (answer.kind === "failed") return <Failed error={answer.error} onRetry={() => retry(attempt + 1)} />;
	return <ContextText spot={spot} kind={kind} text={answer.value} />;
}

/** The committed text as Markdown, or why there is none. */
function ContextText({
	spot,
	kind,
	text,
}: {
	readonly spot: ContextSpot;
	readonly kind: ContextKind;
	readonly text: string | undefined;
}) {
	const { t } = useMessages(messages);
	const inSheet = use(InSheet);
	if (text === undefined) return <Status text={t("messageUnavailable")} />;
	const article = (
		<article
			className={`${styles.context} ${prose.markdown}`}
			data-transcript-context={spot.entry}
			aria-label={t(kind === "pi.compaction" ? "compactionSummary" : "handoffNote")}
		>
			<Markdown text={text} components={imageLinks} breaks />
		</article>
	);
	// A sheet's padding is the room around the text, on its title's keyline; a tab's column is the transcript's.
	return inSheet ? article : <InColumn>{article}</InColumn>;
}

/** Whether the text stands in the phone's sheet (`steps-sheet.tsx`) rather than a tab. */
export const InSheet = createContext(false);

/** A loading or unavailable tab. */
function Status({ text }: { readonly text: string }) {
	return (
		<div className={styles.status}>
			<Text>{text}</Text>
		</div>
	);
}

/** A failed hold or entry read. Only a read can be retried in place. */
function Failed({ error, onRetry }: { readonly error: string; readonly onRetry?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.status}>
			<ErrorLine text={error} />
			{onRetry === undefined ? null : (
				<Button density="compact" hierarchy="secondary" onClick={onRetry}>
					{t("retry")}
				</Button>
			)}
		</div>
	);
}
