// The coding app's default `RailView` (target §20, "The rail"): the app's title with the root place's name, "+ New" at
// the root (what it made opening in the app), the tree switch ("Hide places" / "Show places", pressed while the tree
// shows) and, while the tree shows, the things switch ("Places" / "Places and things"); then the sections the model
// gives, in order, each under its title. With the tree hidden and no plugin's section to take its place (`blank`), an
// empty state with "Show places" below them (Active, often empty, still shows what runs), so the rail is never a blank
// column. The same on a desktop's sidebar and in a phone's drawer; on a phone every control is a 48 px target.

import { Button, EmptyState, Heading, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import { DockToRightIcon, NewButton, useMessages, useMessageText, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";

/** The switches' values. */
const PLACES = "places";
const PLACES_AND_THINGS = "places-and-things";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const touch = narrow ? styles.touch : undefined;
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={model.root}>
			<div className={styles.top}>
				<Heading className={styles.title} level={2} size={5}>
					<span>{t("app")}</span>
					{model.rootName === undefined ? null : <span className={styles.rootName}>{model.rootName}</span>}
				</Heading>
				<NewButton opens workspace={model.root} />
			</div>
			<div className={styles.switches}>
				<IconButton
					aria-label={model.showTree ? t("hidePlaces") : t("showPlaces")}
					aria-pressed={model.showTree}
					className={touch}
					data-coding-tree-switch=""
					hierarchy="tertiary"
					onClick={() => model.setShowTree(!model.showTree)}
				>
					<DockToRightIcon />
				</IconButton>
				{model.showTree ? (
					<SegmentedControl.Root
						aria-label={t("railView")}
						className={styles.things}
						data-coding-things-switch=""
						density="compact"
						onValueChange={(value: string[]) => model.setShowThings(value[0] === PLACES_AND_THINGS)}
						value={[model.showThings ? PLACES_AND_THINGS : PLACES]}
					>
						<SegmentedControl.Item className={touch} value={PLACES}>
							{t("placesOnly")}
						</SegmentedControl.Item>
						<SegmentedControl.Item className={touch} data-coding-show-things="" value={PLACES_AND_THINGS}>
							{t("placesAndThings")}
						</SegmentedControl.Item>
					</SegmentedControl.Root>
				) : null}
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
			{model.blank ? (
				<EmptyState.Root data-coding-rail-empty="">
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={3}>{t("nothingInRail")}</EmptyState.Title>
						</EmptyState.Copy>
						<EmptyState.Actions>
							<Button className={touch} hierarchy="secondary" onClick={() => model.setShowTree(true)}>
								{t("showPlaces")}
							</Button>
						</EmptyState.Actions>
					</EmptyState.Body>
				</EmptyState.Root>
			) : null}
		</nav>
	);
}
