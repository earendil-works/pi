// The board's floating controls (`board-view.tsx`): a pill of tools (hand, pen, text, eraser) with undo and redo at its
// end, and above it the pen's or the text's look (a colour; the pen's width too); the camera (zoom out, the zoom
// shown, zoom in, Fit). Where they float is the stylesheet's, by the board's shape: rows at the bottom while the board
// is as tall as it is wide or taller, columns at the right end while it is wider. Every group is Elanor's icon buttons
// pressed or not, which lay out either way (Elanor's segmented control is horizontal only). They hold no state: the
// view owns what is picked.

import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	AddIcon,
	DrawIcon,
	FitScreenIcon,
	InkEraserIcon,
	PanToolIcon,
	RedoIcon,
	RemoveIcon,
	TitleIcon,
	UndoIcon,
	useCommandKeys,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./board.module.css";
import { RedoCommand, TOOL_COMMANDS, type Tool, UndoCommand } from "./commands.ts";
import type { ItemStyle } from "./contract.ts";
import { messages } from "./messages.ts";

/** The palette's names, in the order the look shows them. */
const COLORS: readonly ItemStyle["color"][] = ["ink", "gray", "red", "orange", "yellow", "green", "blue", "violet"];

/** The tools, in the pill's order; a reader has the hand alone (no pill). */
const TOOLS: readonly Tool[] = ["hand", "pen", "text", "eraser"];

/** Each tool's icon and its name in the messages. */
const TOOL_ICONS = { hand: PanToolIcon, pen: DrawIcon, text: TitleIcon, eraser: InkEraserIcon } as const;
const TOOL_NAMES = { hand: "toolHand", pen: "toolPen", text: "toolText", eraser: "toolEraser" } as const;

/** The pill of tools with undo and redo, and above it the look while the pen or the text tool is picked. */
export function Toolbar(props: {
	readonly tool: Tool;
	readonly onTool: (tool: Tool) => void;
	readonly style: ItemStyle;
	readonly onStyle: (patch: Partial<ItemStyle>) => void;
	readonly onUndo: (() => void) | undefined;
	readonly onRedo: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { tool, style } = props;
	return (
		<div className={styles.dock} data-canvas-dock="">
			{tool === "pen" || tool === "text" ? (
				<div className={styles.panel} data-canvas-look="">
					<fieldset aria-label={t("colour")} className={styles.colors}>
						{COLORS.map((color) => (
							<button
								aria-label={t(color)}
								aria-pressed={style.color === color}
								className={styles.color}
								data-color={color}
								key={color}
								onClick={() => props.onStyle({ color })}
								style={{ background: `var(--canvas-${color})` }}
								title={t(color)}
								type="button"
							/>
						))}
					</fieldset>
					{tool === "pen" ? (
						<>
							<span className={styles.divider} />
							<Choices
								data="stroke"
								label={t("stroke")}
								onPick={(stroke) => props.onStyle({ stroke })}
								options={[
									{ value: "thin", label: t("thin"), icon: <StrokeSample width={1.5} /> },
									{ value: "medium", label: t("medium"), icon: <StrokeSample width={3} /> },
									{ value: "thick", label: t("thick"), icon: <StrokeSample width={5} /> },
								]}
								value={style.stroke}
							/>
						</>
					) : null}
				</div>
			) : null}
			<div className={styles.panel} data-canvas-tools="">
				<fieldset aria-label={t("tools")} className={styles.choices}>
					{TOOLS.map((each) => (
						<ToolItem key={each} onTool={props.onTool} pressed={tool === each} tool={each} />
					))}
				</fieldset>
				<span className={styles.divider} />
				<History onRedo={props.onRedo} onUndo={props.onUndo} />
			</div>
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
			hierarchy={pressed ? "secondary" : "tertiary"}
			onClick={() => onTool(tool)}
			title={label}
		>
			<Icon />
		</IconButton>
	);
}

/** A group of choices, one pressed: Elanor's icon buttons, each named in its label and tooltip. */
function Choices<V extends string>(props: {
	readonly label: string;
	readonly value: V;
	readonly options: readonly { readonly value: V; readonly label: string; readonly icon: ReactNode }[];
	readonly onPick: (value: V) => void;
	readonly data: string;
}) {
	return (
		<fieldset aria-label={props.label} className={styles.choices}>
			{props.options.map((option) => (
				<IconButton
					aria-label={option.label}
					aria-pressed={props.value === option.value}
					{...{ [`data-${props.data}`]: option.value }}
					density="compact"
					hierarchy={props.value === option.value ? "secondary" : "tertiary"}
					key={option.value}
					onClick={() => props.onPick(option.value)}
					title={option.label}
				>
					{option.icon}
				</IconButton>
			))}
		</fieldset>
	);
}

/** A width drawn as its choice's icon: a line that thick, in the text's colour. */
function StrokeSample({ width }: { readonly width: number }) {
	return (
		<svg aria-hidden="true" className={styles.sample} viewBox="0 0 20 20">
			<line stroke="currentColor" strokeLinecap="round" strokeWidth={width} x1="4" x2="16" y1="16" y2="4" />
		</svg>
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
		<div className={styles.choices}>
			<IconButton
				aria-label={undoLabel}
				data-canvas-undo=""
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
				disabled={onRedo === undefined}
				hierarchy="tertiary"
				onClick={onRedo}
				title={redoLabel}
			>
				<RedoIcon />
			</IconButton>
		</div>
	);
}

/** The camera: zoom out, the zoom shown (a press: 100%), zoom in, Fit. */
export function CameraControls(props: {
	readonly zoom: number;
	readonly onZoomOut: () => void;
	readonly onZoomIn: () => void;
	readonly onReset: () => void;
	readonly onFit: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={`${styles.panel} ${styles.camera}`} data-canvas-camera="">
			<IconButton
				aria-label={t("zoomOut")}
				data-canvas-zoom-out=""
				density="compact"
				hierarchy="tertiary"
				onClick={props.onZoomOut}
				title={t("zoomOut")}
			>
				<RemoveIcon />
			</IconButton>
			<Button
				aria-label={t("zoomReset")}
				data-canvas-zoom=""
				density="compact"
				hierarchy="tertiary"
				onClick={props.onReset}
				title={t("zoomReset")}
			>
				{t("zoom", Math.round(props.zoom * 100))}
			</Button>
			<IconButton
				aria-label={t("zoomIn")}
				data-canvas-zoom-in=""
				density="compact"
				hierarchy="tertiary"
				onClick={props.onZoomIn}
				title={t("zoomIn")}
			>
				<AddIcon />
			</IconButton>
			<IconButton
				aria-label={t("fit")}
				data-canvas-fit=""
				density="compact"
				hierarchy="tertiary"
				onClick={props.onFit}
				title={t("fit")}
			>
				<FitScreenIcon />
			</IconButton>
		</div>
	);
}
