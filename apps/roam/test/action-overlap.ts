// A component's `useAction` `overlap` outside React, for the tests of page code that takes one (a model, a socket, a
// path read): the call's value, or its refusal's message as the words, in the background context.

import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/pi-roam/v1";
import type { Result } from "@earendil-works/pi-roam/v1/web";

/** Runs `call` as `useAction`'s `overlap` does, its refusal's words the error's message; never throws or rejects. */
export async function actionOverlap<T>(
	call: (context: Context) => T | Promise<T>,
): Promise<Exclude<Result<T>, { readonly kind: "busy" }>> {
	try {
		return { kind: "done", value: await call(BACKGROUND_CONTEXT) };
	} catch (error) {
		return { kind: "failed", error: error instanceof Error ? error.message : String(error) };
	}
}
