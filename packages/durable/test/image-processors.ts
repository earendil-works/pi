// The image processors Durable's image tests run against, each through its Node entry: Photon and pi-images.
import { createNodePhotonImages } from "@earendil-works/pi-durable/images/node";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import type { ImageProcessor } from "../src/tools/image-processor.ts";

/** A processor's Node entry, by its name in test titles. */
export type ProcessorEntry = {
	readonly name: string;
	create(options?: { readonly worker?: boolean; readonly idleMs?: number }): Promise<ImageProcessor>;
};

export const PROCESSORS: readonly ProcessorEntry[] = [
	{ name: "Photon", create: createNodePhotonImages },
	{ name: "pi-images", create: createNodePiImages },
];
