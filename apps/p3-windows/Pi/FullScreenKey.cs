// F11 puts the window in full screen and back, also while the page has the keyboard. WebView2 keeps the keys the page
// does not handle away from XAML (measured: with the web view focused, F11 raised no KeyDown and no
// KeyboardAccelerator, on the element or its parents), so the window registers F11 as a hot key, only while it is the
// active window: no other app loses F11, and this one gets it wherever its focus is. The hot key arrives as WM_HOTKEY
// at the window, which this subclasses (comctl32's SetWindowSubclass) to see it. Another app holding F11 as its own hot
// key keeps it: then F11 does nothing here.
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using Microsoft.UI;
using Microsoft.UI.Xaml;

namespace Pi;

/// <summary>F11 for a window while it is active.</summary>
static unsafe partial class FullScreenKey
{
	const uint WM_HOTKEY = 0x0312, VK_F11 = 0x7A, MOD_NOREPEAT = 0x4000;
	const int HotKey = 1;

	/// <summary>This subclass's id among the window's subclasses (FirstFrame's is another).</summary>
	const nuint Subclass = 1;

	/// <summary>
	/// F11 runs <paramref name="toggle"/> (on the UI thread) while <paramref name="window"/> is active, until it closes.
	/// </summary>
	public static void Attach(Window window, Action toggle)
	{
		var hwnd = Win32Interop.GetWindowFromWindowId(window.AppWindow.Id);
		var handle = GCHandle.Alloc(toggle);
		if (!SetWindowSubclass(hwnd, &Proc, Subclass, GCHandle.ToIntPtr(handle)))
			throw new InvalidOperationException("FullScreenKey: no subclass");
		bool registered = false;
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
			if (registered) UnregisterHotKey(hwnd, HotKey);
			RemoveWindowSubclass(hwnd, &Proc, Subclass);
			handle.Free();
		};
	}

	[UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
	static nint Proc(nint hwnd, uint message, nint wParam, nint lParam, nuint id, nint data)
	{
		// A hot key queued just before the window lost the foreground is not for it any more.
		if (message == WM_HOTKEY && wParam == HotKey && GetForegroundWindow() == hwnd)
		{
			// The handle Attach registered with the subclass, alive until the window closed.
			((Action)GCHandle.FromIntPtr(data).Target!)();
			return 0;
		}
		return DefSubclassProc(hwnd, message, wParam, lParam);
	}

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool RegisterHotKey(nint hwnd, int id, uint modifiers, uint key);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool UnregisterHotKey(nint hwnd, int id);

	[LibraryImport("user32.dll")]
	private static partial nint GetForegroundWindow();

	[LibraryImport("comctl32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool SetWindowSubclass(
		nint hwnd, delegate* unmanaged[Stdcall]<nint, uint, nint, nint, nuint, nint, nint> proc, nuint id, nint data);

	[LibraryImport("comctl32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool RemoveWindowSubclass(
		nint hwnd, delegate* unmanaged[Stdcall]<nint, uint, nint, nint, nuint, nint, nint> proc, nuint id);

	[LibraryImport("comctl32.dll")]
	private static partial nint DefSubclassProc(nint hwnd, uint message, nint wParam, nint lParam);
}
