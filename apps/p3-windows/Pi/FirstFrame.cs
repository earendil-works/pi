// The window comes on screen in the page's colour. Until XAML's frames are composed, Windows shows the window's own
// surface, which it erases in the system's colour (white in light, black in dark, seen by the flash test), not the
// page's. So the window erases its surface in the page's colour (WM_ERASEBKGND, through comctl32's SetWindowSubclass),
// and stays cloaked (DWM composes it but shows nothing) from before it is first shown until XAML rendered its first
// frame, as Windows Terminal does against the same flash. Measured in the VM without a GPU: without the cloak the flash
// test saw white, black or grey in most runs; cloaked but erased in the system's colour, black or white for one reading
// as the window came on screen in most runs. With a GPU it saw nothing either way.
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
using Pi.Core;

namespace Pi;

/// <summary>What a window shows before XAML's first frame: the page's colour, never the system's.</summary>
static unsafe partial class FirstFrame
{
	const uint DWMWA_CLOAK = 13, WM_ERASEBKGND = 0x14;

	/// <summary>This subclass's id among the window's subclasses (FullScreenKey's is another).</summary>
	const nuint Subclass = 2;

	/// <summary>
	/// Erases <paramref name="window"/>'s surface in <paramref name="background"/> (read at each erase: it follows the
	/// theme), and cloaks it now (before it is activated) until its first rendered frame.
	/// </summary>
	public static void Paint(Window window, Func<Rgb> background)
	{
		var hwnd = Win32Interop.GetWindowFromWindowId(window.AppWindow.Id);
		var handle = GCHandle.Alloc(background);
		if (!SetWindowSubclass(hwnd, &Erase, Subclass, GCHandle.ToIntPtr(handle)))
			throw new InvalidOperationException("FirstFrame: no subclass");
		Cloak(hwnd, true);
		void Rendered(object? sender, object args)
		{
			CompositionTarget.Rendered -= Rendered;
			Cloak(hwnd, false);
		}
		CompositionTarget.Rendered += Rendered;
		window.Closed += (_, _) =>
		{
			// A window closed before its first frame must not be uncloaked after it is gone.
			CompositionTarget.Rendered -= Rendered;
			RemoveWindowSubclass(hwnd, &Erase, Subclass);
			handle.Free();
		};
	}

	[UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
	static nint Erase(nint hwnd, uint message, nint wParam, nint lParam, nuint id, nint data)
	{
		if (message != WM_ERASEBKGND) return DefSubclassProc(hwnd, message, wParam, lParam);
		// The handle Paint registered with the subclass, alive until the window closed.
		var rgb = ((Func<Rgb>)GCHandle.FromIntPtr(data).Target!)();
		var brush = CreateSolidBrush((uint)(rgb.R | rgb.G << 8 | rgb.B << 16));
		GetClientRect(hwnd, out var client);
		// wParam is the window's device context.
		FillRect(wParam, ref client, brush);
		DeleteObject(brush);
		return 1;
	}

	static void Cloak(nint hwnd, bool cloaked)
	{
		int value = cloaked ? 1 : 0;
		Marshal.ThrowExceptionForHR(DwmSetWindowAttribute(hwnd, DWMWA_CLOAK, ref value, sizeof(int)));
	}

	[StructLayout(LayoutKind.Sequential)]
	struct Win32Rect
	{
		public int Left, Top, Right, Bottom;
	}

	[LibraryImport("dwmapi.dll")]
	private static partial int DwmSetWindowAttribute(nint hwnd, uint attribute, ref int value, int size);

	[LibraryImport("gdi32.dll")]
	private static partial nint CreateSolidBrush(uint color);

	[LibraryImport("gdi32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool DeleteObject(nint gdiObject);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool GetClientRect(nint hwnd, out Win32Rect rect);

	[LibraryImport("user32.dll")]
	private static partial int FillRect(nint dc, ref Win32Rect rect, nint brush);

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
