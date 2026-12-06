// How the window runs an async script in the page and reads what it answers (the sign-in's scripts: PageSignIn).
// WebView2's `ExecuteScriptAsync` (and `ExecuteScriptWithResultAsync`) does not await a promise, so PageHost runs these
// through DevTools' `Runtime.evaluate` (`CallDevToolsProtocolMethodAsync`), which does with `awaitPromise`, and gives
// the value back with `returnByValue`. Built and read here, without WebView2. The answer is a trust boundary of sorts:
// the page's own script may have replaced what the script uses, so anything but a string is a failure.
using System.Text;
using System.Text.Json;

namespace Pi.Core;

/// <summary>An async script run through DevTools' <c>Runtime.evaluate</c>.</summary>
public static class PageScript
{
	/// <summary>The method's name.</summary>
	public const string Method = "Runtime.evaluate";

	/// <summary>The parameters that run <paramref name="script"/> and await its promise, as JSON.</summary>
	public static string Parameters(string script)
	{
		using var buffer = new MemoryStream();
		using (var writer = new Utf8JsonWriter(buffer))
		{
			writer.WriteStartObject();
			writer.WriteString("expression", script);
			writer.WriteBoolean("awaitPromise", true);
			writer.WriteBoolean("returnByValue", true);
			writer.WriteEndObject();
		}
		return Encoding.UTF8.GetString(buffer.ToArray());
	}

	/// <summary>
	/// The string the script answered, read from the method's <paramref name="answer"/>; throws for a script that threw
	/// or answered anything else (never with the script's text, which may hold a token).
	/// </summary>
	public static string Value(string answer)
	{
		using var document = JsonDocument.Parse(answer);
		var root = document.RootElement;
		if (root.ValueKind == JsonValueKind.Object && !root.TryGetProperty("exceptionDetails", out _) &&
			root.TryGetProperty("result", out var result) && result.ValueKind == JsonValueKind.Object &&
			result.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.String)
			return value.GetString()!;
		throw new InvalidOperationException("the page's script failed or answered no text");
	}
}
