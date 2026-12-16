// The Preferences section of the person's own modal route: every preference's row (`PreferenceViews`) under its
// group's heading, the groups in the order they first come (two plugins naming one group by the same text share it),
// the rows of no group last. The section draws each row (the title, the line under it); the preference's own component
// draws its control at the row's end, named by the row, in a boundary of its own: a failing one leaves the others.
// The current Pi's owner also sees Start app under This Pi.

import { Grid } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import { RowHeading, useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { type PreferenceView, PreferenceViews } from "@earendil-works/p4/v1/web/preferences";
import { type ReactNode, useMemo } from "react";
import styles from "./me-sections.module.css";
import { messages } from "./messages.ts";
import { SettingRow, SettingRows } from "./setting-row.tsx";
import { StartAppPreference } from "./start-app.tsx";
import { ViewBoundary } from "./view-boundary.tsx";

/** A group of the preferences' rows: its heading (`undefined`: the rows of no group, last) and its rows. */
type PreferenceGroup = { readonly heading: string | undefined; readonly views: readonly PreferenceView[] };

/** Every preference's row under its group's heading (see the file's head). */
export function Preferences() {
	const views = useRegistry(PreferenceViews);
	const text = useMessageText();
	const groups = useMemo(() => preferenceGroups(views ?? [], text), [views, text]);
	return (
		<div className={styles.body} data-preferences="">
			{groups.map((group) => (
				<section className={styles.group} data-preference-group={group.heading ?? ""} key={group.heading ?? ""}>
					{group.heading === undefined ? null : <RowHeading>{group.heading}</RowHeading>}
					<SettingRows>
						{group.views.map((view) => (
							<PreferenceRow key={view.preference.name} view={view} />
						))}
					</SettingRows>
				</section>
			))}
			<StartAppPreference />
		</div>
	);
}

/**
 * `views` by group: one group per heading as it reads (`text`), so two plugins naming one group share it, in the order
 * the groups first come; the rows of no group last, under no heading.
 */
function preferenceGroups(
	views: readonly PreferenceView[],
	text: (message: MessageData) => string,
): readonly PreferenceGroup[] {
	const grouped = new Map<string, PreferenceView[]>();
	const rest: PreferenceView[] = [];
	for (const view of views) {
		if (view.group === undefined) {
			rest.push(view);
			continue;
		}
		const heading = text(view.group);
		const listed = grouped.get(heading);
		if (listed === undefined) grouped.set(heading, [view]);
		else listed.push(view);
	}
	const groups = [...grouped].map(([heading, listed]) => ({ heading, views: listed }));
	return rest.length === 0 ? groups : [...groups, { heading: undefined, views: rest }];
}

/** A preference's row: its title and line, its control at the end; the whole row in its boundary. */
function PreferenceRow({ view }: { readonly view: PreferenceView }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { component: Control } = view;
	return (
		<ViewBoundary code={[Control]} details={t("details")} frame={FailedRow} title={t("stopped")} what="a preference">
			<SettingRow
				data={{ "data-preference": view.preference.name }}
				description={view.description === undefined ? undefined : text(view.description)}
				label={text(view.title)}
			>
				{(named) => <Control {...named} />}
			</SettingRow>
		</ViewBoundary>
	);
}

/** A failed row: its failure across the grid's whole width, where the row stood. */
function FailedRow({ children }: { readonly children: ReactNode }) {
	return <Grid.Item>{children}</Grid.Item>;
}
