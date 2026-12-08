// The coding app's default `RailView` (target §20, "The rail"): its top row, "+ New session" at the rail's root (the
// add sheet on a session's make form there, what it made opening in the app) and ⋯, a menu with "New project…" (the
// add sheet on a project's make form at the root) and the things switch ("Show things" / "Hide things"); then the
// sections the model gives, in order, a plugin's own under its title (the coding plugin's Places has none). The same
// on a desktop's sidebar and in a phone's drawer; on a phone every control is a 48 px target. A plugin wanting another
// rail replaces this view (`componentOf(RailView, MyRail, { replaces: true })`).

import { Button, Heading, IconButton, Menu } from "@earendil-works/elanor-react";
import { type KindName, SessionWorkspace } from "@earendil-works/p4/v1";
import {
	AddIcon,
	AddThing,
	MoreHorizIcon,
	useMessages,
	useMessageText,
	useNarrowViewport,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const popup = usePopup();
	const touch = narrow ? styles.touch : undefined;
	// The kind the add sheet is open on at the root, if it is.
	const [adding, setAdding] = useState<KindName | undefined>(undefined);
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={model.root}>
			<div className={styles.top}>
				{model.offers(model.root, SessionWorkspace.name) ? (
					<Button
						className={`${styles.newSession} ${touch ?? ""}`}
						data-coding-new-session=""
						hierarchy="tertiary"
						iconStart={<AddIcon />}
						onClick={() => setAdding(SessionWorkspace.name)}
					>
						{t("newSession")}
					</Button>
				) : (
					<span className={styles.newSession} />
				)}
				<Menu.Root {...popup}>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("railMenu")}
								className={touch}
								data-coding-rail-menu=""
								density="compact"
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup data-coding-rail-menu-items="">
								{model.offers(model.root, Project.name) ? (
									<Menu.Item data-coding-new-project="" onClick={() => setAdding(Project.name)}>
										{t("newProject")}
									</Menu.Item>
								) : null}
								<Menu.Item
									data-coding-things-switch={model.showThings ? "on" : "off"}
									onClick={() => model.setShowThings(!model.showThings)}
								>
									{model.showThings ? t("hideThings") : t("showThings")}
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</div>
			{model.sections.map(({ id, title, Section }) => (
				<section className={styles.section} data-coding-section={id} key={id}>
					{title === undefined ? null : (
						<Heading className={styles.sectionTitle} level={3} size={6}>
							{text(title)}
						</Heading>
					)}
					<Section model={model} root={model.root} />
				</section>
			))}
			{adding === undefined ? null : (
				<AddThing
					onAdded={() => setAdding(undefined)}
					onClose={() => setAdding(undefined)}
					opens
					start={{ kind: adding }}
					workspace={model.root}
				/>
			)}
		</nav>
	);
}
