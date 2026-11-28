// What every UI test needs once: a test process that sees Windows in physical pixels (per-monitor DPI aware), as the
// app does, so hit tests and input land where they are meant to.
using System.Runtime.InteropServices;

namespace Pi.UITests;

/// <summary>The UI tests' assembly setup.</summary>
[TestClass]
public static partial class Setup
{
	/// <summary>Makes the test process per-monitor DPI aware (v2).</summary>
	[AssemblyInitialize]
	public static void DpiAware(TestContext context) => SetProcessDpiAwarenessContext(-4);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool SetProcessDpiAwarenessContext(nint value);
}
