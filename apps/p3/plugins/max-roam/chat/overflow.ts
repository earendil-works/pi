// PORT: in the source, the check for a context too long was pi-ai's own (`isContextOverflow` from
// "@earendil-works/pi-ai/utils/overflow"), the same the server uses before it compacts. The port may import pi-ai's
// types only, so the error-message half of that check (the one the chat uses: it has only the error's text) is
// copied here from pi-ai 1.6.1, patterns and all.

/**
 * Regex patterns to detect context overflow errors from different providers. These patterns match error messages
 * returned when the input exceeds the model's context window or the provider's request byte-size limit.
 */
const OVERFLOW_PATTERNS = [
	/prompt (?:is )?too long/i, // Anthropic and z.ai token overflow
	/prompt exceeds max length/i, // z.ai CN endpoint token overflow
	/(?<![a-z0-9_])request_too_large(?![a-z0-9_])/i, // Anthropic request byte-size error code, not a longer identifier
	/input is too long for requested model/i, // Amazon Bedrock
	/exceeds the context window/i, // OpenAI (Completions & Responses API)
	/exceeds (?:the )?(?:model'?s )?maximum context length(?: of [\d,]+ tokens?|\s*\([\d,]+\))/i, // OpenAI-compatible proxies (LiteLLM)
	/context window exceeded/i, // LiteLLM pre-call check (ContextWindowExceededError)
	/input token count.*exceeds the maximum/i, // Google (Gemini)
	/maximum prompt length is \d+/i, // xAI (Grok)
	/reduce the length of the messages/i, // Groq
	/maximum context length is \d+ tokens/i, // OpenRouter (most backends)
	/exceeds (?:the )?maximum allowed input length of [\d,]+ tokens?/i, // OpenRouter/Poolside
	/input \(\d+ tokens\) is longer than the model'?s context length \(\d+ tokens\)/i, // Together AI
	/exceeds the limit of \d+/i, // GitHub Copilot
	/exceeds the available context size/i, // llama.cpp server
	/greater than the context length/i, // LM Studio
	/context window exceeds limit/i, // MiniMax
	/exceeded model token limit/i, // Kimi For Coding
	/too large for model with \d+ maximum context length/i, // Mistral
	/prompt has [\d,]+ tokens?, but the configured context size is [\d,]+ tokens?/i, // DS4 server
	/model_context_window_exceeded/i, // z.ai non-standard finish_reason surfaced as error text
	/prompt too long; exceeded (?:max )?context length/i, // Ollama explicit overflow error
	/range of input length should be/i, // DashScope / Qwen Token Plan
	/context[_ ]length[_ ]exceeded/i, // Generic fallback
	/too many tokens/i, // Generic fallback
	/token limit exceeded/i, // Generic fallback
	// HTTP 413 means request-size overflow regardless of provider or body text.
	// Match raw SDK errors and formatProviderError's prefix, not a status mentioned in the body.
	/^(?:[\w -]+ API error \(413\):|413(?:\s|:|$))/i,
];

/**
 * Patterns that indicate non-overflow errors (e.g. rate limiting, server errors). Error messages matching any of
 * these are excluded from overflow detection even if they also match an OVERFLOW_PATTERN.
 */
const NON_OVERFLOW_PATTERNS = [
	/^(Throttling error|Service unavailable):/i, // AWS Bedrock non-overflow errors
	/rate limit/i, // Generic rate limiting
	/too many requests/i, // Generic HTTP 429 style
];

/** Whether an error's text says that the context was too long for the model (pi-ai's error-message check). */
export function isOverflowErrorText(errorMessage: string): boolean {
	if (NON_OVERFLOW_PATTERNS.some((pattern) => pattern.test(errorMessage))) return false;
	return OVERFLOW_PATTERNS.some((pattern) => pattern.test(errorMessage));
}
