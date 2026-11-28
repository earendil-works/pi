// A Pi's data directory as the app knows it, the key of its WebView2 profile (PiProfile in Pi.Core) until the Pi's id is
// readable (ERNDL-1088): its real path (links and junctions followed, in the file system's own spelling), else, while
// there is no directory yet, the full path as given; without a trailing separator. As the macOS app's
// `piDataDirectory` (PiDataStore.swift), but a `..` is collapsed by its spelling, as Windows itself does with a path.
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Pi;

/// <summary>A Pi's data directory as the app knows it.</summary>
static unsafe partial class PiDataDirectory
{
	/// <summary>
	/// The real path of <paramref name="directory"/>, else (no such directory yet) its full path; no trailing separator.
	/// Throws when the directory is there but its real path cannot be read: another spelling would be another Pi.
	/// </summary>
	public static string RealPath(string directory)
	{
		var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(directory));
		// No access asked for, only the final path; FILE_FLAG_BACKUP_SEMANTICS opens a directory. As an extended path, so a
		// long one is not taken for one that does not exist.
		var extended = full.StartsWith(@"\\?\", StringComparison.Ordinal) ? full
			: full.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + full[2..]
			: @"\\?\" + full;
		using var handle = CreateFile(extended, 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, 0, OPEN_EXISTING,
			FILE_FLAG_BACKUP_SEMANTICS, 0);
		if (handle.IsInvalid)
		{
			int error = Marshal.GetLastPInvokeError();
			if (error is ERROR_FILE_NOT_FOUND or ERROR_PATH_NOT_FOUND) return full;
			throw new Win32Exception(error, $"PiDataDirectory: {full} cannot be opened");
		}
		var buffer = new char[32_768];
		uint length;
		fixed (char* path = buffer) length = GetFinalPathNameByHandle(handle, path, (uint)buffer.Length, 0);
		if (length == 0 || length >= buffer.Length)
			throw new Win32Exception(Marshal.GetLastPInvokeError(), $"PiDataDirectory: no real path of {full}");
		var real = new string(buffer, 0, (int)length);
		// The final path comes as \\?\C:\... (or \\?\UNC\server\share\...): the key is the path a person writes.
		if (real.StartsWith(@"\\?\UNC\", StringComparison.Ordinal)) real = @"\\" + real[8..];
		else if (real.StartsWith(@"\\?\", StringComparison.Ordinal)) real = real[4..];
		return Path.TrimEndingDirectorySeparator(real);
	}

	const uint FILE_SHARE_READ = 0x1, FILE_SHARE_WRITE = 0x2, FILE_SHARE_DELETE = 0x4, OPEN_EXISTING = 3;
	const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
	const int ERROR_FILE_NOT_FOUND = 2, ERROR_PATH_NOT_FOUND = 3;

	[LibraryImport("kernel32.dll", EntryPoint = "CreateFileW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
	private static partial SafeFileHandle CreateFile(
		string name, uint access, uint share, nint security, uint disposition, uint flags, nint template);

	[LibraryImport("kernel32.dll", EntryPoint = "GetFinalPathNameByHandleW", SetLastError = true)]
	private static partial uint GetFinalPathNameByHandle(SafeFileHandle file, char* path, uint length, uint flags);
}
