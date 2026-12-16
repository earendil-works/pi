// The tour's box: the owner's Pi as Global draws it, a frame holding a block per thing, each named as it really is.
// Below Global's things, once the tour reached it, the onboarding session: a frame of its own, a small copy of each of
// Global's things come down into it (the coding tools faded once hidden there), and what lives in it (its agent, the
// widget it made); once moved into a project, the project's frame around it with the project's own instructions.
// What the current step is about is lit, so the person sees where it happens.

import {
	BuildIcon,
	ChatBubbleIcon,
	CodeIcon,
	ComputerIcon,
	DescriptionIcon,
	EditSquareIcon,
	FolderIcon,
	KeyIcon,
	LayersIcon,
	SettingsIcon,
	SmartToyIcon,
	TerminalIcon,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { messages } from "./messages.ts";
import styles from "./tour.module.css";
import type { TourThings } from "./tour-things.ts";

/** A part of the box the tour shows or lights: a thing, a frame, or the session's hidden tools. */
export type Part =
	| "global"
	| "provider"
	| "defaults"
	| "machine"
	| "tools"
	| "agents"
	| "skills"
	| "session"
	| "agent"
	| "hidden"
	| "widget"
	| "project"
	| "instructions";

/** The box: Global, its things, the session and its project as far as the tour reached; `lit` what the step is about. */
export function TourBox({
	things,
	shown,
	lit,
	session,
	project,
}: {
	readonly things: TourThings;
	readonly shown: ReadonlySet<Part>;
	readonly lit: ReadonlySet<Part>;
	/** The session's name. */
	readonly session: string;
	/** The project's name (none: the session is in Global). */
	readonly project: string | undefined;
}) {
	const { t } = useMessages(messages);
	// The defaults exist from the first start; their block names the model new sessions start with.
	const labels: Record<Global, string | undefined> = { ...things, defaults: things.model ?? t("noModel") };
	const global = GLOBAL.filter((name) => shown.has(name) && labels[name] !== undefined);
	const hidden = things.toolsInSession?.hidden === true;
	const sessionFrame = (
		<Frame icon={ChatBubbleIcon} lit={lit.has("session")} name={session} tone="session">
			<div className={styles.copies}>
				{global.map((name) => {
					const Icon = ICONS[name];
					return (
						<span
							className={styles.copy}
							data-hidden={name === "tools" && hidden ? "" : undefined}
							data-lit={name === "tools" && lit.has("hidden") ? "" : undefined}
							data-tone="global"
							key={name}
						>
							<Icon />
						</span>
					);
				})}
				{things.instructions === undefined ? null : (
					<span className={styles.copy} data-tone="project">
						<EditSquareIcon />
					</span>
				)}
			</div>
			<div className={styles.row}>
				{shown.has("agent") && things.agent !== undefined ? (
					<Block
						icon={SmartToyIcon}
						label={things.agent}
						lit={lit.has("agent")}
						title={t("agent")}
						tone="session"
					/>
				) : null}
				{things.widget === undefined ? null : (
					<Block
						icon={CodeIcon}
						label={things.widget}
						lit={lit.has("widget")}
						title={t("widget")}
						tone="session"
					/>
				)}
			</div>
		</Frame>
	);
	return (
		<Frame icon={LayersIcon} lit={lit.has("global")} name={t("global")} tone="global">
			<div className={styles.row}>
				{global.map((name) => (
					<Block
						icon={ICONS[name]}
						key={name}
						label={labels[name] ?? ""}
						lit={lit.has(name)}
						title={t(name)}
						tone="global"
					/>
				))}
			</div>
			{!shown.has("session") ? null : project === undefined ? (
				sessionFrame
			) : (
				<Frame icon={FolderIcon} lit={lit.has("project")} name={project} tone="project">
					{things.instructions === undefined ? null : (
						<div className={styles.row}>
							<Block
								icon={EditSquareIcon}
								label={t("pirate")}
								lit={lit.has("instructions")}
								title={things.instructions}
								tone="project"
							/>
						</div>
					)}
					{sessionFrame}
				</Frame>
			)}
		</Frame>
	);
}

/** Global's things, in the order they come into the box. */
const GLOBAL = ["provider", "defaults", "machine", "tools", "agents", "skills"] as const;

type Global = (typeof GLOBAL)[number];

/** A block's colour, one of the Pi mark's per frame: Global's, the session's, the project's. */
type Tone = "global" | "session" | "project";

/** Each of Global's things' icon. */
const ICONS: Record<Global, ComponentType> = {
	provider: KeyIcon,
	defaults: SettingsIcon,
	machine: ComputerIcon,
	tools: TerminalIcon,
	agents: DescriptionIcon,
	skills: BuildIcon,
};

/** A workspace as a frame: its icon and name on top, what it holds below; lit while the step is about it. */
function Frame({
	icon: Icon,
	name,
	tone,
	lit,
	children,
}: {
	readonly icon: ComponentType;
	readonly name: string;
	readonly tone: Tone;
	readonly lit: boolean;
	readonly children: ReactNode;
}) {
	return (
		<div className={styles.frame} data-lit={lit ? "" : undefined} data-tone={tone}>
			<span className={styles.frameLabel}>
				<Icon />
				{name}
			</span>
			{children}
		</div>
	);
}

/** A thing as a block: its icon on a tile, what it is and its name under it; it drops in, lit while the step is about it. */
function Block({
	icon: Icon,
	title,
	label,
	tone,
	lit,
}: {
	readonly icon: ComponentType;
	readonly title: string;
	readonly label: string;
	readonly tone: Tone;
	readonly lit: boolean;
}) {
	return (
		<div className={styles.thing} data-lit={lit ? "" : undefined}>
			<span aria-hidden className={styles.block} data-tone={tone}>
				<Icon />
			</span>
			<span className={styles.thingTitle}>{title}</span>
			<span className={styles.thingLabel} title={label}>
				{label}
			</span>
		</div>
	);
}
