// The app's hook into its window's procedure: one subclass (comctl32's SetWindowSubclass) per window, which hands each
// message to the handlers added to it (FirstFrame.cs erases the window's surface, FullScreenKey.cs takes its hot key)
// and every other message to the window as before. It owns what a subclass needs: the procedure Windows calls, the
// handle that keeps this object alive for it, and their removal when the window closes.
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using Microsoft.UI;
using Microsoft.UI.Xaml;

namespace Pi;

/// <summary>A window's messages, for the app's handlers.</summary>
sealed unsafe partial class WindowSubclass
{
	/// <summary>The subclass's id among the window's subclasses (XAML's own are on other procedures).</summary>
	const nuint Id = 1;

	readonly List<Func<uint, nint, nint, nint?>> handlers = [];

	/// <summary>The window's handle.</summary>
	public nint Window { get; }

	/// <summary>Subclasses <paramref name="window"/> until it closes.</summary>
	public WindowSubclass(Window window)
	{
		Window = Win32Interop.GetWindowFromWindowId(window.AppWindow.Id);
		var self = GCHandle.Alloc(this);
		if (!SetWindowSubclass(Window, &Proc, Id, GCHandle.ToIntPtr(self)))
		{
			self.Free();
			throw new InvalidOperationException("WindowSubclass: no subclass");
		}
		window.Closed += (_, _) =>
		{
			RemoveWindowSubclass(Window, &Proc, Id);
			self.Free();
		};
	}

	/// <summary>
	/// Adds <paramref name="handler"/>: it gets each message with its two parameters and returns the message's result,
	/// or none to leave it to the next handler and then to the window.
	/// </summary>
	public void Add(Func<uint, nint, nint, nint?> handler) => handlers.Add(handler);

	[UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
	static nint Proc(nint hwnd, uint message, nint wParam, nint lParam, nuint id, nint data)
	{
		// The handle the constructor registered with the subclass, alive until the window closed.
		var subclass = (WindowSubclass)GCHandle.FromIntPtr(data).Target!;
		try
		{
			foreach (var handler in subclass.handlers)
				if (handler(message, wParam, lParam) is { } result) return result;
		}
		catch (Exception error)
		{
			// A throw out of an UnmanagedCallersOnly procedure ends the process at once, unlogged: the app's rule instead.
			App.End(error);
		}
		return DefSubclassProc(hwnd, message, wParam, lParam);
	}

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
