// What of a board a view shows (`Camera`): the board point at the view's top left and how many pixels a board unit
// takes. Kept per person and board in a stored page slot, so a reload opens where they were; screen points and board
// points converted, a zoom about a point, a pan, and the camera that fits a region.

import { nullable, num, obj, type Static } from "@earendil-works/pi-roam/v1";
import type { Rect } from "./contract.ts";
import type { BoardPoint } from "./geometry.ts";
import { canvasWeb } from "./web-plugin.ts";

/** What of the board a view shows: the board point at its top left, and pixels per board unit. */
const CameraValue = obj({ x: num(), y: num(), zoom: num() });

/** What of the board a view shows (see `CameraValue`). */
export type Camera = Static<typeof CameraValue>;

/** The closest and the farthest a view zooms: 10% to 800%. */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;

/** Each board's camera, by the board's id (`null`: none yet, the view fits the board). */
export const BoardCamera = canvasWeb.pageSlot<Camera | null>("camera", {
	initial: null,
	stored: { version: 1, schema: nullable(CameraValue) },
});

/** The board point under screen point `point` (pixels from the view's top left). */
export function boardPoint(camera: Camera, [sx, sy]: BoardPoint): BoardPoint {
	return [camera.x + sx / camera.zoom, camera.y + sy / camera.zoom];
}

/** `camera` zoomed by `factor` about screen point `point`: the board point under it stays under it. */
export function zoomedAt(camera: Camera, factor: number, point: BoardPoint): Camera {
	const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camera.zoom * factor));
	const [bx, by] = boardPoint(camera, point);
	return { x: bx - point[0] / zoom, y: by - point[1] / zoom, zoom };
}

/** `camera` moved by `dx`, `dy` screen pixels (the board follows the pointer). */
export function panned(camera: Camera, dx: number, dy: number): Camera {
	return { ...camera, x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom };
}

/** The camera showing `region` whole in a view `width` by `height` pixels, centred, at 100% at most. */
export function fitted(region: Rect, width: number, height: number): Camera {
	const margin = 0.1;
	const zoom = Math.min(
		1,
		Math.max(ZOOM_MIN, Math.min(width / Math.max(region.w, 1), height / Math.max(region.h, 1)) * (1 - margin)),
	);
	return { x: region.x + region.w / 2 - width / 2 / zoom, y: region.y + region.h / 2 - height / 2 / zoom, zoom };
}
