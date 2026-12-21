// The page's background colour, light and dark: Pi Roam's `--semantic-color-background-canvas` (Elanor's `pi` tokens,
// graphite 25 and graphite 900). The window, the cover over the web view and WebView2's own background are painted in
// it, so nothing shows in another colour before the page draws (ERNDL-1085, "no flash"); the flash test reads it back
// from the screen.
namespace Pi.Core;

/// <summary>An opaque sRGB colour.</summary>
public readonly record struct Rgb(byte R, byte G, byte B);

/// <summary>The page's background colour.</summary>
public static class PageBackground
{
	/// <summary>In light mode.</summary>
	public static readonly Rgb Light = new(0xF8, 0xF8, 0xF8);

	/// <summary>In dark mode.</summary>
	public static readonly Rgb Dark = new(0x16, 0x16, 0x16);
}
