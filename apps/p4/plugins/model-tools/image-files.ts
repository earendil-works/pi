// Where `generate_images` writes its images: the session's uploads folder on the machine its conversation works on
// (`~/.pi/p4/uploads/<session>`, the files plugin's `UPLOADS_FOLDER`, where a composer's uploads land), made when
// missing, through the call's environment. Each image gets a random prefix before its name (`3fa9c21b-cat.png`, as an
// upload's), so two calls naming their images alike never meet; several images of one call are numbered (`-2`, `-3`).

import { randomBytes } from "node:crypto";
import { type Context, PluginError } from "@earendil-works/p4/v1";
import { UPLOADS_FOLDER } from "@earendil-works/p4/v1/files";
import type { ExecutionEnv, ImageContent } from "@earendil-works/p4/v1/worker";
import { modelToolsPlugin } from "./plugin.ts";

/** An image written: its full path on the machine and its type. */
export type SavedImage = { readonly path: string; readonly mimeType: string };

/**
 * Writes `images` of session `session` to its uploads folder through `env`, named after `name`; answers their full
 * paths, in order. Refused (with the machine's reason, never its bytes) when the folder or a file can't be written.
 */
export async function savedImages(
	env: ExecutionEnv,
	session: string,
	name: string,
	images: readonly ImageContent[],
	context: Context,
): Promise<SavedImage[]> {
	if (images.length === 0) return [];
	const folder = written(await env.absolutePath(`~/${UPLOADS_FOLDER}/${session}`, context));
	written(await env.createDir(folder, { recursive: true }, context));
	const prefix = randomBytes(4).toString("hex");
	const saved: SavedImage[] = [];
	for (const [at, image] of images.entries()) {
		const file = `${prefix}-${name}${at === 0 ? "" : `-${at + 1}`}${extensionOf(image.mimeType)}`;
		const path = written(await env.joinPath([folder, file], context));
		written(await env.writeFile(path, Buffer.from(image.data, "base64"), context));
		saved.push({ path, mimeType: image.mimeType });
	}
	return saved;
}

/** The extension of an image of type `mimeType` (`.bin` for a type no viewer knows). */
function extensionOf(mimeType: string): string {
	return EXTENSIONS.get(mimeType) ?? ".bin";
}

/** The image types models answer, with their files' extensions. */
const EXTENSIONS: ReadonlyMap<string, string> = new Map([
	["image/png", ".png"],
	["image/jpeg", ".jpg"],
	["image/webp", ".webp"],
	["image/gif", ".gif"],
]);

/** `result`'s value; its failure as the tool's refusal (the machine's message: a path and a reason). */
function written<T>(
	result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error },
): T {
	if (result.ok) return result.value;
	throw new PluginError(
		modelToolsPlugin.id("not-written"),
		`model-tools: the images could not be written: ${result.error.message}`,
	);
}
