// A session in the Tabs app (the mockup's): its header (chat or work, its title, where it sits and where it works, whom
// a piece of work reports to, whether its agent set it up yet, the setup toggle), then the transcript and the composer
// (the page's own `Transcript` and `SessionComposer`), the transcript marking it read; the setup panel beside it on
// demand. A first message written on the new-session screen that was refused shows above the composer with its text.

import { IconButton } from "@earendil-works/elanor-react";
import { AgentKind, MAIN_CONVERSATION, withTicks } from "@earendil-works/p4/v1";
import {
	BuildIcon,
	ChatBubbleIcon,
	SessionComposer,
	SettingsIcon,
	Transcript,
	useErrorText,
	useHeld,
	useLive,
	useMessages,
	useThings,
	useWatch,
	useWorkspace,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { TabsSetup } from "./contract.ts";
import { RailButton } from "./frame.tsx";
import { useMarkRead } from "./mark-read.ts";
import { messages } from "./messages.ts";
import { SetupPanel } from "./setup-panel.tsx";
import styles from "./tabs.module.css";
import { type FirstMessage, useTabsApp } from "./tabs-app.tsx";
import { placeOf, sessionsOf } from "./tree.tsx";

/** Session `session`'s pane. */
export function SessionPane({ session }: { readonly session: string }) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const [setupOpen, setSetupOpen] = useState(false);
	const onShown = useMarkRead(session);
	const held = useWorkspace(session);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const setup = useWatch(withTicks(useLive(useHeld(TabsSetup, { session })), "read")?.setup);
	const folder = useFolder(session);
	const parent = info?.parent ?? undefined;
	const reportsTo =
		setup?.reportTo == null ? undefined : sessionsOf(app.tree).find(({ row }) => row.id === setup.reportTo)?.row;
	const title = info?.name === undefined || info.name === "" ? t("newName") : info.name;
	const first = app.first?.session === session ? app.first : undefined;
	return (
		<div className={styles.sessionPane} data-roam-tabs-session={session} data-setup={setupOpen ? "" : undefined}>
			<div className={styles.sessionMain}>
				<header className={styles.paneHead}>
					<RailButton />
					<div className={styles.headText}>
						<div className={styles.titleRow}>
							<span className={styles.titleIcon}>
								{setup?.use === "work" ? <BuildIcon /> : <ChatBubbleIcon />}
							</span>
							<h1 className={styles.title}>{title}</h1>
						</div>
						<div className={styles.meta}>
							<span className={styles.metaKind}>{setup?.use === "work" ? t("work") : t("chat")}</span>
							{parent === undefined ? null : <Meta>{placeOf(app.tree, parent)}</Meta>}
							{folder === undefined ? null : (
								<Meta>
									<code className={styles.metaCwd}>{shortFolder(folder)}</code>
								</Meta>
							)}
							{reportsTo === undefined ? null : <Meta>{t("reportsTo", reportsTo.name)}</Meta>}
						</div>
					</div>
					{setup !== undefined && !setup.configured ? (
						<button
							className={styles.unconfigured}
							data-roam-tabs-unconfigured=""
							onClick={() => setSetupOpen(true)}
							title={t("notConfiguredHint")}
							type="button"
						>
							<WarningIcon />
							<span className={styles.unconfiguredText}>{t("notConfigured")}</span>
						</button>
					) : null}
					<IconButton
						aria-label={t("setup")}
						aria-pressed={setupOpen}
						data-roam-tabs-setup-toggle=""
						hierarchy="tertiary"
						onClick={() => setSetupOpen(!setupOpen)}
					>
						<SettingsIcon />
					</IconButton>
				</header>
				<div className={styles.conversation}>
					<Transcript conversation={MAIN_CONVERSATION} onShown={onShown} session={session} />
					{first === undefined ? null : <FirstRefused first={first} />}
					<SessionComposer conversation={MAIN_CONVERSATION} session={session} />
				</div>
			</div>
			{setupOpen ? (
				<SetupPanel
					folder={folder}
					place={parent === undefined ? "" : placeOf(app.tree, parent)}
					session={session}
				/>
			) : null}
		</div>
	);
}

/** One more fact of the header, after a dot. */
function Meta({ children }: { readonly children: ReactNode }) {
	return (
		<>
			<span className={styles.metaSep}>·</span>
			<span className={styles.metaItem}>{children}</span>
		</>
	);
}

/** The first message, once its send was refused: why, and its text to send again. */
function FirstRefused({ first }: { readonly first: FirstMessage }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [failure, setFailure] = useState<{ readonly error: unknown } | undefined>(undefined);
	useEffect(() => {
		let current = true;
		first.sent.catch((error: unknown) => {
			if (current) setFailure({ error });
		});
		return () => {
			current = false;
		};
	}, [first.sent]);
	if (failure === undefined) return null;
	return (
		<div className={styles.firstRefused} data-roam-tabs-first-refused="" role="alert">
			<p>
				{t("firstNotSent")} {errorText(failure.error)}
			</p>
			<blockquote>{first.text}</blockquote>
		</div>
	);
}

/**
 * Where session `session`'s main conversation works: as its agent thing reports it, else the session's own folder
 * (`location`); `undefined` while unknown or nowhere.
 */
export function useFolder(session: string): string | undefined {
	// The session's own agent thing: its kind's last row, linked right here (as the transcript's composer finds it).
	const listed = useThings(session, { of: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const agent = useLive(
		useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.id } : undefined, {
			follow: ["conversations"],
		}),
	);
	const read = withTicks(agent, "read");
	const conversations = useWatch(read?.conversations);
	const location = useWatch(read?.location);
	const main = conversations?.rows.find((row) => row.conversation === MAIN_CONVERSATION)?.location;
	return (main ?? location)?.folder;
}

/** A folder under the home folder as `~/…`. */
export function shortFolder(folder: string): string {
	const home = /^\/(?:Users|home)\/[^/]+/.exec(folder)?.[0];
	return home === undefined ? folder : `~${folder.slice(home.length)}`;
}
