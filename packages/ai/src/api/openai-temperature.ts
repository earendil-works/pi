// Decides whether OpenAI Completions and Responses requests carry temperature.

/**
 * Whether to send temperature, given the model's `supportsTemperature` and the reasoning effort the
 * request ends up with. OpenAI GPT-5.1+ and GPT-6 models reject temperature unless the effort is none.
 * A request without an effort (GitHub Copilot with thinking off, or Completions formats without an
 * effort field) sends none: the host's default effort is unknown, and a rejected request is worse
 * than a dropped temperature.
 */
export function sendsTemperature(supportsTemperature: boolean | "effort-none", effort: string | undefined): boolean {
	return supportsTemperature === "effort-none" ? effort === "none" : supportsTemperature;
}
