// The Pi the app shows, as p4 names it, as the macOS app's PiChoice.swift: the default Pi
// (`%LOCALAPPDATA%\Pi\Pis\default`), or the Pi in the data directory the command line's `-PiDataDirectory <path>`
// names (`p4 --dir <path>`; the macOS app reads a user default of the same name, which its launch argument sets too).
// The path's environment variables are expanded (`%LOCALAPPDATA%\Pi\Pis\dev`), as the macOS app expands a `~`.
//
// TODO: a packaged app (MSIX) gets no command line when started from Start or the taskbar: give the package an app
// execution alias (`uap5:AppExecutionAlias` in Package/AppxManifest.xml, e.g. `pi.exe`), so `pi.exe -PiDataDirectory
// <path>` starts it with one, and decide whether a choice outlives one launch (the macOS app's
// `defaults write … PiDataDirectory`: a stored setting, ApplicationData's local settings here).
namespace Pi.Core;

/// <summary>The Pi the app shows: the default Pi, or the Pi in a chosen data directory.</summary>
public static class PiChoice
{
	/// <summary>The command line's argument naming a Pi's data directory, the path after it.</summary>
	public const string Argument = "-PiDataDirectory";

	/// <summary>
	/// The data directory <paramref name="arguments"/> name (the path after <see cref="Argument"/>, its environment
	/// variables expanded; the last one where it is given twice), or <c>null</c> for the default Pi: none given, or
	/// one with no path after it.
	/// </summary>
	public static string? DataDirectory(IReadOnlyList<string> arguments)
	{
		string? chosen = null;
		for (int at = 0; at < arguments.Count - 1; at++)
		{
			if (!string.Equals(arguments[at], Argument, StringComparison.OrdinalIgnoreCase)) continue;
			string path = arguments[at + 1];
			if (path.Length > 0) chosen = Environment.ExpandEnvironmentVariables(path);
		}
		return chosen;
	}
}
