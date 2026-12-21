// The Session Info pane, a side entry of a session view: a debugging view of everything the session stores and runs,
// one section a tab (its piece of the address, so Back returns to the section shown before). It holds the session's
// `SessionDebug` on its worker (holding it starts the worker, as opening the session does) and the session's agent
// thing on the server; each section loads what it shows, again whenever Durable's live task graph settles after a
// change, so a running agent's trace grows as it works.

import { Dropdown, IconButton, Tabs, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	NotAvailable,
	RefreshIcon,
	useHeld,
	useMessages,
	usePopup,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { ContextSection } from "./context-section.tsx";
import { INFO_SECTIONS, type InfoSection, type InfoSpot } from "./contract.web.ts";
import { DataSection } from "./data-section.tsx";
import styles from "./info.module.css";
import { type Debug, useTick } from "./loads.ts";
import { messages } from "./messages.ts";
import { OverviewSection } from "./overview-section.tsx";
import { SessionDebug } from "./own.ts";
import { PromptSection } from "./prompt-section.tsx";
import { conversationIsLive, TasksSection } from "./tasks-section.tsx";
import { TraceSection } from "./trace-section.tsx";

/** The pane for session `session` at its route's section; `conversation` the one the view is bound to. */
export function SessionInfoPane({ session, conversation, route }: SidePartProps<InfoSpot>) {
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionInfo bound={conversation} key={session} route={route} session={session} />;
}

/** What the pane reads of the session's worker: the live task graph, which moves its tick. */
const READ = ["tasks"] as const;

/** The pane of one session: its `SessionDebug`, or why it can't be held. */
function SessionInfo({
	session,
	bound,
	route,
}: {
	readonly session: SessionId;
	readonly bound: ConversationKey;
	readonly route: ViewRoute<InfoSpot>;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionDebug, { session }, READ);
	switch (hold.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "unavailable":
			return (
				<div className={styles.body} data-debug-refused="">
					<NotAvailable />
					<p className={styles.note}>{hold.why ?? t("noAccess")}</p>
				</div>
			);
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready": {
			const debug = hold.held.can.configure;
			if (debug === undefined) return <p className={styles.note}>{t("noAccess")}</p>;
			return <Sections bound={bound} debug={debug} route={route} session={session} tasks={hold.held.data.tasks} />;
		}
	}
}

/** The pane's bar (its tabs, the conversation picker, Refresh) over the section its route names. */
function Sections({
	session,
	bound,
	route,
	debug,
	tasks,
}: {
	readonly session: SessionId;
	readonly bound: ConversationKey;
	readonly route: ViewRoute<InfoSpot>;
	readonly debug: Debug;
	readonly tasks: unknown;
}) {
	const { t } = useMessages(messages);
	const [refresh, setRefresh] = useState(0);
	const tick = useTick(tasks, refresh);
	const { section } = route.value;
	const conversation = route.value.conversation ?? bound;
	const go = (next: InfoSection) =>
		route.go({ section: next, ...(route.value.conversation === undefined ? {} : { conversation }) });
	return (
		<div className={styles.pane} data-debug-pane={section}>
			<div className={styles.toolbar}>
				<Tabs.Root className={styles.tabs} onValueChange={(next) => go(next as InfoSection)} value={section}>
					<Tabs.List aria-label={t("tabs")}>
						{INFO_SECTIONS.map((each) => (
							<Tabs.Tab data-debug-tab={each} key={each} value={each}>
								{t(TAB_TITLES[each])}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				<div className={styles.barEnd}>
					{PER_CONVERSATION.has(section) ? (
						<ConversationPicker
							onPick={(picked) => route.replace({ section, conversation: picked })}
							session={session}
							value={conversation}
						/>
					) : null}
					<IconButton
						aria-label={t("refresh")}
						density="compact"
						hierarchy="tertiary"
						onClick={() => setRefresh((n) => n + 1)}
					>
						<RefreshIcon />
					</IconButton>
				</div>
			</div>
			<div className={styles.body}>
				<SectionBody
					conversation={conversation}
					debug={debug}
					section={section}
					session={session}
					tasks={tasks}
					tick={tick}
				/>
			</div>
		</div>
	);
}

/** Each section's tab title. */
const TAB_TITLES = {
	overview: "tabOverview",
	trace: "tabTrace",
	prompt: "tabPrompt",
	context: "tabContext",
	tasks: "tabTasks",
	data: "tabData",
} as const satisfies Record<InfoSection, string>;

/** The sections that show one conversation, so the bar offers the picker. */
const PER_CONVERSATION: ReadonlySet<InfoSection> = new Set(["trace", "prompt", "context", "data"]);

/** The section `section` shows. */
function SectionBody({
	section,
	session,
	conversation,
	debug,
	tasks,
	tick,
}: {
	readonly section: InfoSection;
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly tasks: unknown;
	readonly tick: number;
}) {
	switch (section) {
		case "overview":
			return <OverviewSection debug={debug} session={session} tick={tick} />;
		case "trace":
			// Keyed: the steps loaded are one conversation's.
			return (
				<TraceSection
					conversation={conversation}
					debug={debug}
					key={conversation}
					live={conversationIsLive(tasks, conversation)}
					tick={tick}
				/>
			);
		case "prompt":
			return <PromptSection conversation={conversation} debug={debug} tick={tick} />;
		case "context":
			return <ContextSection conversation={conversation} debug={debug} tick={tick} />;
		case "tasks":
			return <TasksSection debug={debug} tasks={tasks} tick={tick} />;
		case "data":
			return (
				<DataSection conversation={conversation} debug={debug} key={conversation} session={session} tick={tick} />
			);
	}
}

/** What the picker reads of the session's agent thing: its conversations, as the worker reported them. */
const AGENT_READ = ["main", "conversations"] as const;

/** The conversation picker: the session's conversations as its agent thing lists them, the main one first. */
function ConversationPicker({
	session,
	value,
	onPick,
}: {
	readonly session: SessionId;
	readonly value: ConversationKey;
	readonly onPick: (conversation: ConversationKey) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const agent = useSessionAgent(session, AGENT_READ);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : [];
	const main = agent.kind === "ready" ? agent.held.data.main : undefined;
	const items = rows
		.map((row) => ({
			value: row.conversation,
			label: t("conversationName", row.conversation === main ? t("main") : row.name, row.conversation),
		}))
		.sort((a, b) => (a.value === main ? -1 : b.value === main ? 1 : 0));
	if (!items.some((item) => item.value === value)) items.push({ value, label: value });
	return (
		<Dropdown.Root<string>
			items={items}
			onOpenChange={popup.onOpenChange}
			onValueChange={(next) => {
				if (next !== null && next !== value) onPick(next as ConversationKey);
			}}
			open={popup.open}
			value={value}
		>
			<Dropdown.Trigger aria-label={t("conversation")} data-debug-conversation="">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
