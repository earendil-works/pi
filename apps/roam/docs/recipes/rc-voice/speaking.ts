// The voice itself: here only how long it would speak.

/** Speaks `lines` one after another. */
export async function speakLines(lines: readonly { readonly text: string }[]): Promise<{ seconds: number }> {
	return { seconds: lines.reduce((sum, { text }) => sum + text.split(" ").length, 0) };
}
