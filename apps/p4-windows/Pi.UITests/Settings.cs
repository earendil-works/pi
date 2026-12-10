// Windows settings a UI test changes for its run and puts back afterwards, also when it fails: the apps' light or dark
// mode, Windows' animation effects, the text size. They are the signed-in person's, so each change is undone on
// dispose.
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Pi.UITests;

/// <summary>Windows settings for a test's run.</summary>
static partial class Settings
{
	/// <summary>Apps in light or dark (Settings, Personalization, Colors) until disposed, then as before.</summary>
	public static IDisposable AppsTheme(bool dark) =>
		Value(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", dark ? 0 : 1);

	/// <summary>Windows' animation effects off until disposed, then as before.</summary>
	public static IDisposable NoWindowAnimation()
	{
		int before = 0;
		if (!SystemParametersInfo(SPI_GETCLIENTAREAANIMATION, 0, ref before, 0))
			Assert.Fail("Windows' animation setting unreadable");
		if (!SystemParametersInfo(SPI_SETCLIENTAREAANIMATION, 0, 0, SPIF_SENDCHANGE))
			Assert.Fail("Windows' animation setting unchanged");
		return new Restore(() => SystemParametersInfo(SPI_SETCLIENTAREAANIMATION, 0, before, SPIF_SENDCHANGE));
	}

	/// <summary>
	/// Text size (Settings, Accessibility) at <paramref name="percent"/> until disposed, then as before.
	/// </summary>
	public static IDisposable TextScale(int percent) =>
		Value(@"Software\Microsoft\Accessibility", "TextScaleFactor", percent);

	/// <summary>
	/// The person's registry value <paramref name="name"/> under <paramref name="key"/> set to <paramref name="value"/>
	/// until disposed, then as before (removed if there was none).
	/// </summary>
	static IDisposable Value(string key, string name, int value)
	{
		using var opened = Registry.CurrentUser.CreateSubKey(key);
		var before = opened.GetValue(name);
		opened.SetValue(name, value, RegistryValueKind.DWord);
		return new Restore(() =>
		{
			using var again = Registry.CurrentUser.CreateSubKey(key);
			if (before is null) again.DeleteValue(name, false);
			else again.SetValue(name, before, RegistryValueKind.DWord);
		});
	}

	sealed class Restore(Action restore) : IDisposable
	{
		public void Dispose() => restore();
	}

	const uint SPI_GETCLIENTAREAANIMATION = 0x1042, SPI_SETCLIENTAREAANIMATION = 0x1043, SPIF_SENDCHANGE = 0x2;

	[LibraryImport("user32.dll", EntryPoint = "SystemParametersInfoW")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool SystemParametersInfo(uint action, uint param, ref int value, uint flags);

	[LibraryImport("user32.dll", EntryPoint = "SystemParametersInfoW")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool SystemParametersInfo(uint action, uint param, nint value, uint flags);
}
