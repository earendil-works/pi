// F11 puts the window in full screen and back, also while the page has the keyboard. WebView2 keeps the keys the page
// does not handle away from XAML (measured: with the web view focused, F11 raised no KeyDown and no
// KeyboardAccelerator, on the element or its parents), so the window registers F11 as a hot key, only while it is the
// active window: no other app loses F11, and this one gets it wherever its focus is. The hot key arrives as WM_HOTKEY
// at the window (WindowSubclass.cs). Another app holding F11 as its own hot key keeps it: then F11 does nothing here.
using System.Runtime.InteropServices;
using Microsoft.UI.Xaml;

namespace Pi;

/// <summary>F11 for a window while it is active.</summary>
static partial class FullScreenKey
{
	const uint WM_HOTKEY = 0x0312, VK_F11 = 0x7A, MOD_NOREPEAT = 0x4000;
	const int HotKey = 1;

	/// <summary>
	/// F11 runs <paramref name="toggle"/> (on the UI thread, from the dispatcher's next turn) while
	/// <paramref name="window"/> is active, until it closes;
	/// the hot key arrives through <paramref name="messages"/>.
	/// </summary>
	public static void Attach(Window window, WindowSubclass messages, Action toggle)
	{
		var hwnd = messages.Window;
		bool registered = false;
		bool closed = false;
		messages.Add((message, wParam, _) =>
		{
			// A hot key queued just before the window lost the foreground is not for it any more.
			if (message != WM_HOTKEY || wParam != HotKey || GetForegroundWindow() != hwnd) return null;
			// On the dispatcher's next turn, not inside the window procedure: the toggle measures the window and calls
			// WinRT, and a failure there is logged as WinUI's unhandled ones are (App.xaml.cs) rather than ending the
			// process from the procedure.
			window.DispatcherQueue.TryEnqueue(() =>
			{
				// Still this window's key by then: not closed, still in front.
				if (!closed && GetForegroundWindow() == hwnd) toggle();
			});
			return 0;
		});
		window.Activated += (_, args) =>
		{
			if (args.WindowActivationState == WindowActivationState.Deactivated)
			{
				if (registered) UnregisterHotKey(hwnd, HotKey);
				registered = false;
			}
			else if (!registered) registered = RegisterHotKey(hwnd, HotKey, MOD_NOREPEAT, VK_F11);
		};
		window.Closed += (_, _) =>
		{
			closed = true;
			if (registered) UnregisterHotKey(hwnd, HotKey);
		};
	}

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool RegisterHotKey(nint hwnd, int id, uint modifiers, uint key);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool UnregisterHotKey(nint hwnd, int id);

	[LibraryImport("user32.dll")]
	private static partial nint GetForegroundWindow();
}
