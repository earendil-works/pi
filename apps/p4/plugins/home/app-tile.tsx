// An app's tile on Home (`AppTile`): its icon over its name, the whole a button. Home's two apps (Coding, Craft
// an app) draw their icon on the brand's pixel grid (`PIXEL_GLYPHS`): grey until the app is ready, tinted while
// it asks for a model provider or is pointed at, lit in the logo's colours column by column (the cells' own staggered
// transition) once it is ready. The returning Home draws the same two tiles, lit.

import type { CSSProperties } from "react";
import styles from "./app-tile.module.css";

/** A logo colour, as the pixel grids name them. */
type LogoColor = "coral" | "yellow" | "blue" | "cyan";

/** An icon on the pixel grid: its columns (five rows) and its cells, each `[row, column, colour]`. */
export type PixelGlyph = {
	readonly columns: number;
	readonly cells: readonly (readonly [number, number, LogoColor])[];
};

/** The first run's two apps' icons: Coding's `</>` and Craft an app's plus. */
export const PIXEL_GLYPHS = {
	coding: {
		columns: 9,
		cells: [
			[0, 2, "coral"],
			[1, 1, "coral"],
			[2, 0, "coral"],
			[3, 1, "coral"],
			[4, 2, "coral"],
			[0, 5, "yellow"],
			[1, 5, "yellow"],
			[2, 4, "yellow"],
			[3, 3, "yellow"],
			[4, 3, "yellow"],
			[0, 6, "blue"],
			[1, 7, "blue"],
			[2, 8, "blue"],
			[3, 7, "blue"],
			[4, 6, "blue"],
		],
	},
	craft: {
		columns: 5,
		cells: [
			[0, 2, "coral"],
			[1, 2, "coral"],
			[2, 0, "blue"],
			[2, 1, "blue"],
			[2, 2, "yellow"],
			[2, 3, "cyan"],
			[2, 4, "cyan"],
			[3, 2, "yellow"],
			[4, 2, "yellow"],
		],
	},
} as const satisfies Record<string, PixelGlyph>;

/** How a tile stands: at rest (grey), aside (another app asks), asking for a model provider (tinted), or ready (lit). */
export type TileState = "rest" | "aside" | "asking" | "lit";

/** What a tile takes (see `AppTile`). */
export type AppTileProps = {
	readonly glyph: PixelGlyph;
	readonly title: string;
	readonly state: TileState;
	/** The tile pressed (the tile, which an opening app grows from). */
	readonly onPress: (tile: HTMLButtonElement) => void;
	/** "Ready" for assistive tech once it is lit (the lit icon says it to the eye). */
	readonly readyNote?: string;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/** One app's tile (see the file's head). */
export function AppTile({ glyph, title, state, onPress, readyNote, data }: AppTileProps) {
	return (
		<button
			aria-description={state === "lit" ? readyNote : undefined}
			className={styles.tile}
			data-state={state}
			onClick={(event) => onPress(event.currentTarget)}
			type="button"
			{...data}
		>
			<span
				aria-hidden="true"
				className={styles.glyph}
				data-glyph=""
				style={{ gridTemplateColumns: `repeat(${glyph.columns}, var(--cell))` }}
			>
				{glyph.cells.map(([row, column, color]) => (
					<i data-color={color} key={`${row}:${column}`} style={cellStyle(row, column)} />
				))}
			</span>
			<span className={styles.title}>{title}</span>
			<span className={styles.status} />
		</button>
	);
}

/** A cell's place on the grid and its column, which staggers its lighting (`--column`). */
function cellStyle(row: number, column: number): CSSProperties & { readonly "--column": number } {
	return { gridArea: `${row + 1} / ${column + 1}`, "--column": column };
}
