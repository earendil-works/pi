// A session's area on a phone: the strip of its tabs (`SessionStripView`, the built-in `session-strip-view.tsx` or a
// plugin's replacement) over the area's tabs (`SessionTabs`), then the view shown. The transcript stays mounted (it keeps
// its draft), as does a view that keeps mounted, hidden; another view mounts only while shown. The area's moves own
// focus, previews and history.

import { Tabs } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import { useComponent } from "@earendil-works/p4/v1/web";
import { type Pane, PaneShown } from "@earendil-works/p4/v1/web/layout";
import { hasAddChoices } from "./add-view.tsx";
import { TRANSCRIPT } from "./area-grid.ts";
import styles from "./coding.module.css";
import { CodingScreenTitle, SessionStripView } from "./contract.web.ts";
import { CodingScreenTitleImpl, SessionTitle, ShownSessionTitle } from "./screen-title.tsx";
import { SessionStripViewImpl } from "./session-strip-view.tsx";
import type { SessionTabs } from "./session-tabs.ts";

/** The strip over `tabs`, then the shown one of `panes` (the transcript's and the views' the area draws), in tab order. */
export function SessionStrip({
	panes,
	tabs,
	titleSession,
}: {
	readonly panes: readonly Pane[];
	readonly tabs: SessionTabs;
	readonly titleSession?: SessionId;
}) {
	const { shown } = tabs;
	// When a plugin replaces either part it controls where it goes. Only compose the two built-in views.
	const title = useComponent(CodingScreenTitle);
	const strip = useComponent(SessionStripView);
	const together =
		title === CodingScreenTitleImpl &&
		strip === SessionStripViewImpl &&
		(tabs.views.length > 1 || hasAddChoices(tabs));
	const byId = new Map(panes.map((pane) => [pane.pane, pane]));
	return (
		<Tabs.Root className={styles.stripForm} data-coding-strip-form="" value={shown}>
			{together && titleSession !== undefined ? (
				<ShownSessionTitle
					session={titleSession}
					render={(heading) => <SessionStripViewImpl heading={heading} tabs={tabs} />}
				/>
			) : (
				<>
					{titleSession === undefined ? null : <SessionTitle session={titleSession} />}
					<SessionStripView tabs={tabs} />
				</>
			)}
			{tabs.views.map(({ pane: id }) => {
				// Every tab is one of the panes: the model is made of them.
				const pane = byId.get(id)!;
				// Chat keeps its draft. Other views keep their mount only on request, with no scroll keeper while hidden.
				if (id === TRANSCRIPT)
					return (
						<Tabs.Panel
							className={styles.stripChat}
							data-coding-strip-body={TRANSCRIPT}
							hidden={shown !== TRANSCRIPT}
							keepMounted
							key={id}
							value={TRANSCRIPT}
						>
							<PaneShown value={shown === TRANSCRIPT}>{pane.content}</PaneShown>
						</Tabs.Panel>
					);
				return id === shown || pane.keepMounted === true ? (
					<Tabs.Panel
						className={id === shown ? styles.stripView : styles.stripKept}
						data-coding-strip-body={id === shown ? id : undefined}
						data-coding-strip-kept={id === shown ? undefined : id}
						keepMounted
						key={id}
						value={id}
					>
						<PaneShown value={id === shown}>{pane.content}</PaneShown>
					</Tabs.Panel>
				) : null;
			})}
		</Tabs.Root>
	);
}
