// An app's tile on Home (`AppTile`): its icon over its name, the whole a button. The first run's two apps (Coding,
// Craft an app) draw their icon on the brand's pixel grid (`PIXEL_GLYPHS`): grey until the app is ready, tinted while
// it asks for a model provider or is pointed at, lit in the logo's colours column by column (the cells' own staggered
// transition) once it is ready. Another app draws its own icon in the same box. While pressing it again closes what
// it opened (the first run's provider choice), it is expanded and says so with a × in its corner.

import { CloseIcon } from "@earendil-works/p4/v1/web";
import type { ComponentType, CSSProperties, Ref } from "react";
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

/** A tile's face: a pixel glyph, or an app's own icon. */
export type TileFace =
	| { readonly kind: "pixels"; readonly glyph: PixelGlyph }
	| { readonly kind: "icon"; readonly Icon: ComponentType };

/**
 * Where the tile is: the first run (tall, an empty status line keeping its height), or the returning Home's apps grid
 * (shorter, no status line).
 */
export type TilePlace = "first" | "grid";

/** How a tile stands: at rest (grey), aside (another app asks), asking for a model provider (tinted), or ready (lit). */
export type TileState = "rest" | "aside" | "asking" | "lit";

/** What a tile takes (see `AppTile`). */
export type AppTileProps = {
	readonly face: TileFace;
	readonly title: string;
	readonly place: TilePlace;
	readonly state: TileState;
	/** The tile pressed (the tile, which an opening app grows from). */
	readonly onPress: (tile: HTMLButtonElement) => void;
	/** Whether a press closes what the tile opened (expanded, a × in its corner). */
	readonly closes?: boolean;
	/** "Ready" for assistive tech once it is lit (the lit icon says it to the eye). */
	readonly readyNote?: string;
	readonly tileRef?: Ref<HTMLButtonElement>;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/** One app's tile (see the file's head). */
export function AppTile({ face, title, place, state, onPress, closes, readyNote, tileRef, data }: AppTileProps) {
	return (
		<button
			aria-description={state === "lit" ? readyNote : undefined}
			aria-expanded={closes === undefined ? undefined : closes}
			className={styles.tile}
			data-place={place}
			data-state={state}
			onClick={(event) => onPress(event.currentTarget)}
			ref={tileRef}
			type="button"
			{...data}
		>
			{face.kind === "pixels" ? (
				<span
					aria-hidden="true"
					className={styles.glyph}
					data-glyph=""
					style={{ gridTemplateColumns: `repeat(${face.glyph.columns}, var(--cell))` }}
				>
					{face.glyph.cells.map(([row, column, color]) => (
						<i data-color={color} key={`${row}:${column}`} style={cellStyle(row, column)} />
					))}
				</span>
			) : (
				<span aria-hidden="true" className={styles.icon} data-glyph="">
					<face.Icon />
				</span>
			)}
			{closes === true ? (
				<span aria-hidden="true" className={styles.closes} data-tile-closes="">
					<CloseIcon />
				</span>
			) : null}
			<span className={styles.title}>{title}</span>
			{place === "first" ? <span className={styles.status} /> : null}
		</button>
	);
}

/** A cell's place on the grid and its column, which staggers its lighting (`--column`). */
function cellStyle(row: number, column: number): CSSProperties & { readonly "--column": number } {
	return { gridArea: `${row + 1} / ${column + 1}`, "--column": column };
}
