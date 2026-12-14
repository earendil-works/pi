// The application: one window showing the Pi its command line chooses (PiWindow.xaml.cs, PiChoice in Pi.Core); a
// command line p4 would refuse says why in a message box and ends the app, never shows another Pi. A failure nobody
// handles ends the app (`End`, Unawaited in Pi.Core): its one line goes to `crash.log` in the app's data folder first,
// so a crash leaves a trace; one WinUI raises as unhandled is logged the same way before WinUI ends the app.
using System.Runtime.InteropServices;
using Microsoft.UI.Xaml;
using Pi.Core;

namespace Pi;

/// <summary>The application.</summary>
public partial class App : Application
{
	PiWindow? window;

	/// <summary>The application, its resources loaded.</summary>
	public App()
	{
		InitializeComponent();
		UnhandledException += (_, args) => Log(args.Exception);
	}

	/// <inheritdoc/>
	protected override void OnLaunched(LaunchActivatedEventArgs args)
	{
		var choice = PiChoice.Of(Environment.GetCommandLineArgs(), Environment.CurrentDirectory);
		if (choice is PiChoice.Refused refused)
		{
			MessageBox(0, $"{refused.Reason.TrimEnd('.')}.\n\n{PiChoice.Usage}", "Pi", MB_ICONERROR);
			Exit();
			return;
		}
		window = new PiWindow(choice);
		window.Activate();
	}

	const uint MB_ICONERROR = 0x10;

	[LibraryImport("user32.dll", EntryPoint = "MessageBoxW", StringMarshalling = StringMarshalling.Utf16)]
	private static partial int MessageBox(nint owner, string text, string caption, uint type);

	/// <summary>
	/// Ends the app at once with <paramref name="error"/>: its line in the crash log, then the process ends (Windows
	/// Error Reporting records it), never thrown into whatever called (a WebView2 event handler takes a throw as an
	/// error code and goes on).
	/// </summary>
	public static void End(Exception error)
	{
		try
		{
			Log(error);
		}
		finally
		{
			// Also when the log cannot be written.
			Environment.FailFast($"Pi ended: {error.GetType().FullName} 0x{error.HResult:X8}");
		}
	}

	/// <summary>
	/// Appends <paramref name="error"/>'s line to the crash log (CrashLine in Pi.Core: never its message, which may
	/// quote an owner link or a sign-in).
	/// </summary>
	static void Log(Exception error)
	{
		Directory.CreateDirectory(AppPackage.DataFolder);
		File.AppendAllText(
			Path.Combine(AppPackage.DataFolder, "crash.log"),
			CrashLine.Of(error, DateTimeOffset.Now) + Environment.NewLine);
	}
}
