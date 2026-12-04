// The one line the crash log gets for an error that ends the app (App.End, and WinUI's unhandled ones): when, its type,
// its HRESULT and where it was thrown. Never its message, which may quote an address the app loaded (an owner link
// signs a browser in), unless the error is one of the app's own reasons (AppEndException), whose message is the app's
// own words.
namespace Pi.Core;

/// <summary>The crash log's line for an error.</summary>
public static class CrashLine
{
	/// <summary>The line for <paramref name="error"/>, which ended the app at <paramref name="at"/>.</summary>
	public static string Of(Exception error, DateTimeOffset at)
	{
		string where = error is AppEndException ? error.Message : error.StackTrace?.Split('\n')[0].Trim() ?? "no stack";
		return $"{at:O} {error.GetType().FullName} 0x{error.HResult:X8} {where}";
	}
}
