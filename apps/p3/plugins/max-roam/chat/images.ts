// PORT: in the source this lived in contract.ts (the chat's protocol file, not ported); the one presentational
// helper is copied here as it was.

/** An image as a client renders it: inline data, or an offloaded one's address. */
export function imageSrc(image: { readonly mimeType: string; readonly data: string; readonly src?: unknown }): string {
	return typeof image.src === "string" ? image.src : `data:${image.mimeType};base64,${image.data}`;
}
