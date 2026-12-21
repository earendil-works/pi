// The board's bar (`board-view.tsx`), along its top as a widget's: the tools (pen, text, eraser), undo and redo, the
// colours, the pen's widths, then who is here (another's chip follows their view), Send to the agent, and Clear for
// an Admin. One row, scrolling sideways where the view is too narrow for it (a phone). Elanor's buttons, pressed or
// not; it holds no state: the view owns what is picked.

import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	DeleteIcon,
	DrawIcon,
	InkEraserIcon,
	RedoIcon,
	TitleIcon,
	UndoIcon,
	useCommandKeys,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./board.module.css";
import { RedoCommand, TOOL_COMMANDS, type Tool, UndoCommand } from "./commands.ts";
import type { ItemStyle } from "./contract.ts";
import type { Present } from "./live.ts";
import { messages } from "./messages.ts";

/** The palette's names, in the order the bar shows them. */
const COLORS: readonly ItemStyle["color"][] = ["ink", "gray", "red", "orange", "yellow", "green", "blue", "violet"];

/** The pen's widths, in order. */
const WIDTHS: readonly ItemStyle["stroke"][] = ["thin", "medium", "thick"];

/** How wide each width's sample draws, in its 20-unit icon. */
const SAMPLE: Readonly<Record<ItemStyle["stroke"], number>> = { thin: 1.5, medium: 3, thick: 5 };

/** The tools, their icons and their names in the messages. */
const TOOLS: readonly Tool[] = ["pen", "text", "eraser"];
const TOOL_ICONS = { pen: DrawIcon, text: TitleIcon, eraser: InkEraserIcon } as const;
const TOOL_NAMES = { pen: "toolPen", text: "toolText", eraser: "toolEraser" } as const;

/** The bar (see the file's head); `drawing` false: who is here alone. */
export function Bar(props: {
	readonly drawing: boolean;
	readonly tool: Tool;
	readonly onTool: (tool: Tool) => void;
	readonly style: ItemStyle;
	readonly onStyle: (patch: Partial<ItemStyle>) => void;
	readonly present: readonly Present[];
	readonly onUndo: (() => void) | undefined;
	readonly onRedo: (() => void) | undefined;
	/** Clearing the board, for an Admin; `undefined` for anyone else. */
	readonly onClear: (() => void) | undefined;
	/** Sending the board to the agent (`send.tsx`), for a reader who may. */
	readonly send: ReactNode;
	/** Whose view this one follows (their key), and following someone or no one. */
	readonly following: string | undefined;
	readonly onFollow: (key: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { tool, style } = props;
	return (
		<div className={styles.bar} data-canvas-bar="">
			{props.drawing ? (
				<>
					<fieldset aria-label={t("tools")} className={styles.group}>
						{TOOLS.map((each) => (
							<ToolItem key={each} onTool={props.onTool} pressed={tool === each} tool={each} />
						))}
					</fieldset>
					<span className={styles.divider} />
					<History onRedo={props.onRedo} onUndo={props.onUndo} />
					<span className={styles.divider} />
					<fieldset aria-label={t("colour")} className={styles.group}>
						{COLORS.map((color) => (
							<button
								aria-label={t(color)}
								aria-pressed={style.color === color}
								className={styles.swatch}
								data-color={color}
								key={color}
								onClick={() => props.onStyle({ color })}
								style={{ background: `var(--canvas-${color})` }}
								title={t(color)}
								type="button"
							/>
						))}
					</fieldset>
					<span className={styles.divider} />
					<fieldset aria-label={t("stroke")} className={styles.group}>
						{WIDTHS.map((width) => (
							<IconButton
								aria-label={t(width)}
								aria-pressed={style.stroke === width}
								data-stroke={width}
								density="compact"
								hierarchy={style.stroke === width ? "secondary" : "tertiary"}
								key={width}
								onClick={() => props.onStyle({ stroke: width })}
								title={t(width)}
							>
								<svg aria-hidden="true" className={styles.sample} viewBox="0 0 20 20">
									<line
										stroke="currentColor"
										strokeLinecap="round"
										strokeWidth={SAMPLE[width]}
										x1="4"
										x2="16"
										y1="16"
										y2="4"
									/>
								</svg>
							</IconButton>
						))}
					</fieldset>
				</>
			) : null}
			<span className={styles.spacer} />
			<ul aria-label={t("here")} className={styles.who} data-canvas-who="">
				{props.present.map((one) => {
					const name = one.name || t("agent");
					if (one.me) {
						return (
							<li data-canvas-present={one.key} key={one.key} style={{ background: one.color }} title={name}>
								{t("you", name)}
							</li>
						);
					}
					// Another's chip follows their view; pressed again, it stops.
					const followed = props.following === one.key;
					return (
						<li key={one.key}>
							<button
								aria-pressed={followed}
								className={styles.chip}
								data-canvas-present={one.key}
								onClick={() => props.onFollow(followed ? undefined : one.key)}
								style={{ background: one.color }}
								title={followed ? t("stopFollowing", name) : t("follow", name)}
								type="button"
							>
								{followed ? t("following", name) : name}
							</button>
						</li>
					);
				})}
			</ul>
			{props.send}
			{props.onClear === undefined ? null : (
				<Button
					className={styles.clear}
					data-canvas-clear=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<DeleteIcon />}
					onClick={props.onClear}
				>
					{t("clearAct")}
				</Button>
			)}
		</div>
	);
}

/** One tool: its icon, named in its label and tooltip with its key, pressed while picked. */
function ToolItem({
	tool,
	pressed,
	onTool,
}: {
	readonly tool: Tool;
	readonly pressed: boolean;
	readonly onTool: (tool: Tool) => void;
}) {
	const { t } = useMessages(messages);
	const keys = useCommandKeys(TOOL_COMMANDS[tool]);
	const name = t(TOOL_NAMES[tool]);
	const label = keys === null ? name : `${name} (${keys})`;
	const Icon = TOOL_ICONS[tool];
	return (
		<IconButton
			aria-label={label}
			aria-pressed={pressed}
			data-tool={tool}
			density="compact"
			hierarchy={pressed ? "secondary" : "tertiary"}
			onClick={() => onTool(tool)}
			title={label}
		>
			<Icon />
		</IconButton>
	);
}

/** Undo and redo, each off while there is nothing to take back or do again. */
function History({
	onUndo,
	onRedo,
}: {
	readonly onUndo: (() => void) | undefined;
	readonly onRedo: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const undoKeys = useCommandKeys(UndoCommand);
	const redoKeys = useCommandKeys(RedoCommand);
	const undoLabel = undoKeys === null ? t("undo") : `${t("undo")} (${undoKeys})`;
	const redoLabel = redoKeys === null ? t("redo") : `${t("redo")} (${redoKeys})`;
	return (
		<span className={styles.group}>
			<IconButton
				aria-label={undoLabel}
				data-canvas-undo=""
				density="compact"
				disabled={onUndo === undefined}
				hierarchy="tertiary"
				onClick={onUndo}
				title={undoLabel}
			>
				<UndoIcon />
			</IconButton>
			<IconButton
				aria-label={redoLabel}
				data-canvas-redo=""
				density="compact"
				disabled={onRedo === undefined}
				hierarchy="tertiary"
				onClick={onRedo}
				title={redoLabel}
			>
				<RedoIcon />
			</IconButton>
		</span>
	);
}
