// The two paths for Pi's owner (`OnboardingPaths`): code with Pi (the coding app in Pi, its onboarding session made
// beside the owner's other sessions) or build an app (its place, which opens with the app building guide). Start asks
// the server where the path starts, its workspace made on the first Start, then opens it. Once the onboarding session
// exists, Restart onboarding starts the coding path over (`OnboardingPlaces.restart`). Nothing for anyone else.

import { Button, Card, Heading, Stack, Text } from "@earendil-works/elanor-react";
import type { ViewId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import {
	ChevronRightIcon,
	CodeIcon,
	ErrorLine,
	ShapesIcon,
	useAction,
	useHeld,
	useLinks,
	useMe,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { OnboardingApp, OnboardingPlaces, type PathName } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./paths.module.css";

/** The paths, for Pi's owner. */
export function PathsCard() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else holds nothing.
	const held = useHeld(OnboardingPlaces, owner ? {} : undefined, READ);
	const places = held.kind === "ready" ? held.held : undefined;
	const action = useAction(places);
	if (!owner) {
		return null;
	}
	// Offered once the paths' object is held: its place, then that place in `app`.
	const start = async (path: PathName, app: ViewId) => {
		if (places === undefined) {
			return;
		}
		const opened = await action.run((ctx) => places.plain.open({ path }, ctx));
		if (opened.kind === "done") {
			links.open({ kind: "workspace", workspace: opened.value }, { kind: "app", app });
		}
	};
	return (
		<section className={styles.paths} data-onboarding-paths="">
			<Heading className={styles.label} level={2} size={6}>
				{t("getStarted")}
			</Heading>
			<Stack align="stretch" gap="small">
				<PathRow
					disabled={action.pending}
					icon={CodeIcon}
					onStart={() => start("coding", CodingApp)}
					path="coding"
					title={t("coding")}
					why={t("codingWhy")}
				/>
				<PathRow
					disabled={action.pending}
					icon={ShapesIcon}
					onStart={() => start("build", OnboardingApp)}
					path="build"
					title={t("build")}
					why={t("buildWhy")}
				/>
			</Stack>
			{places === undefined || places.data.session === null ? null : (
				<Button
					data-onboarding-restart=""
					density="compact"
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => places.plain.restart(ctx))}
				>
					{t("restart")}
				</Button>
			)}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</section>
	);
}

/** What the paths read of the owner's onboarding: whether its session exists. */
const READ = ["session"] as const;

/** One path: its icon, title and line, and Start; the whole a button. */
function PathRow({
	disabled,
	icon: Icon,
	onStart,
	path,
	title,
	why,
}: {
	readonly disabled: boolean;
	readonly icon: ComponentType;
	readonly onStart: () => void;
	readonly path: PathName;
	readonly title: string;
	readonly why: string;
}) {
	const { t } = useMessages(messages);
	return (
		<Card
			className={styles.path}
			data-onboarding-path={path}
			render={<button disabled={disabled} onClick={onStart} type="button" />}
		>
			<span aria-hidden className={styles.icon}>
				<Icon />
			</span>
			<span className={styles.words}>
				<Text className={styles.title} render={<span />}>
					{title}
				</Text>
				<Text className={styles.why} render={<span />}>
					{why}
				</Text>
			</span>
			<span aria-hidden className={styles.start}>
				{t("start")}
				<ChevronRightIcon />
			</span>
		</Card>
	);
}
