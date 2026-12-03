// Where the cursor is over the window, for the pointer the page hears of in the titlebar area (PagePointer and
// TitlebarLayout in Pi.Core; ERNDL-1474, section 6). The window gets no mouse message while the cursor is over the
// page: WebView2's own input window takes them (and the caption, Windows' drag region, takes those over it), so the
// window asks Windows where the cursor is instead: every frame (16 ms) while the cursor is over the window, every 100
// ms otherwise (also while the window is minimized), until the window closes. The cursor counts as over the window only
// where the window is the one under it (not another window in front of it), in physical pixels of its client area. A
// failure in a tick ends the app (App.End), as work queued on the dispatcher does.
using System.Runtime.InteropServices;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Pi.Core;

namespace Pi;

/// <summary>The cursor over one window, looked at again and again.</summary>
static partial class CursorWatch
{
	static readonly TimeSpan Frame = TimeSpan.FromMilliseconds(16), Away = TimeSpan.FromMilliseconds(100);

	/// <summary>
	/// Tells <paramref name="moved"/> the cursor's pixel in <paramref name="window"/>'s client area (its handle
	/// <paramref name="hwnd"/>; none: not over it) on each look, until the window closes.
	/// </summary>
	public static void Start(Window window, nint hwnd, Action<PhysicalPoint?> moved)
	{
		var timer = window.DispatcherQueue.CreateTimer();
		timer.Interval = Away;
		timer.Tick += (_, _) => Tick(timer, hwnd, moved);
		timer.Start();
		window.Closed += (_, _) => timer.Stop();
	}

	static void Tick(DispatcherQueueTimer timer, nint window, Action<PhysicalPoint?> moved)
	{
		try
		{
			var cursor = Look(window);
			moved(cursor);
			var next = cursor is null ? Away : Frame;
			if (timer.Interval != next) timer.Interval = next;
		}
		catch (Exception error)
		{
			// Left to WinUI, a failure in a dispatcher's callback ends the process without the crash log's line (Queued).
			App.End(error);
		}
	}

	/// <summary>
	/// The cursor's pixel in <paramref name="window"/>'s client area, if the window is the one under it.
	/// </summary>
	static PhysicalPoint? Look(nint window)
	{
		if (IsIconic(window) || !GetCursorPos(out var point)) return null;
		var under = WindowFromPoint(point);
		if (under == 0 || GetAncestor(under, GA_ROOT) != window || !ScreenToClient(window, ref point)) return null;
		return new PhysicalPoint(point.X, point.Y);
	}

	const uint GA_ROOT = 2;

	/// <summary>A point as Windows has it.</summary>
	[StructLayout(LayoutKind.Sequential)]
	struct Win32Point
	{
		public int X, Y;
	}

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool GetCursorPos(out Win32Point point);

	[LibraryImport("user32.dll")]
	private static partial nint WindowFromPoint(Win32Point point);

	[LibraryImport("user32.dll")]
	private static partial nint GetAncestor(nint hwnd, uint flags);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool ScreenToClient(nint hwnd, ref Win32Point point);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool IsIconic(nint hwnd);
}
