using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

internal static class ChromeExtensions
{
    private const ushort Control = 0x11;
    private const ushort KeyL = 0x4c;
    private const ushort Enter = 0x0d;
    private const uint Keyboard = 1;
    private const uint KeyUp = 2;

    internal static bool Open(ProcessStartInfo start)
    {
        var existing = VisibleWindows();
        var owner = GetForegroundWindow();
        using (Process.Start(start)) { }

        // Chrome ignores chrome:// URLs passed to its executable. Open a new window
        // and use its address bar without touching the user's existing tabs.
        var timer = Stopwatch.StartNew();
        var lastFocusRequest = -500L;
        while (timer.ElapsedMilliseconds < 6500)
        {
            var foreground = GetForegroundWindow();
            if (foreground == owner)
            {
                foreach (var window in VisibleWindows())
                {
                    if (existing.Contains(window) || !IsChrome(window, start.FileName)) continue;
                    SetForegroundWindow(window);
                    break;
                }
                foreground = GetForegroundWindow();
            }
            if (foreground != IntPtr.Zero && !existing.Contains(foreground) && IsChrome(foreground, start.FileName))
            {
                if (Navigate(foreground)) return true;
                if (timer.ElapsedMilliseconds - lastFocusRequest >= 500)
                {
                    Send(foreground, Key(Control), Key(KeyL), Key(KeyL, KeyUp), Key(Control, KeyUp));
                    lastFocusRequest = timer.ElapsedMilliseconds;
                }
            }
            Thread.Sleep(120);
        }
        return false;
    }

    private static bool Navigate(IntPtr window)
    {
        try
        {
            var focused = AutomationElement.FocusedElement;
            if (focused == null || focused.Current.ClassName != "OmniboxViewViews" ||
                focused.Current.ControlType != ControlType.Edit ||
                !InToolbar(focused, window)) return false;
            object pattern;
            if (!focused.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) return false;
            var address = (ValuePattern)pattern;
            if (address.Current.IsReadOnly || GetForegroundWindow() != window) return false;
            var value = address.Current.Value;
            if (value != Setup.ExtensionsPage)
            {
                if (!String.IsNullOrEmpty(value) && value != "about:blank") return false;
                address.SetValue(Setup.ExtensionsPage);
            }
            return address.Current.Value == Setup.ExtensionsPage && Send(window, Key(Enter), Key(Enter, KeyUp));
        }
        catch (ElementNotAvailableException) { return false; }
        catch (InvalidOperationException) { return false; }
        catch (COMException) { return false; }
    }

    private static bool InToolbar(AutomationElement element, IntPtr window)
    {
        var inToolbar = false;
        for (var parent = element; parent != null; parent = TreeWalker.RawViewWalker.GetParent(parent))
        {
            var current = parent.Current;
            if (current.ControlType == ControlType.Document) return false;
            if (current.ControlType == ControlType.ToolBar) inToolbar = true;
            if (new IntPtr(current.NativeWindowHandle) == window) return inToolbar;
        }
        return false;
    }

    private static HashSet<IntPtr> VisibleWindows()
    {
        var windows = new HashSet<IntPtr>();
        EnumWindows((window, parameter) => {
            if (IsWindowVisible(window)) windows.Add(window);
            return true;
        }, IntPtr.Zero);
        return windows;
    }

    private static bool IsChrome(IntPtr window, string executable)
    {
        var name = new StringBuilder(40);
        if (GetClassName(window, name, name.Capacity) == 0 || name.ToString() != "Chrome_WidgetWin_1") return false;
        uint processId;
        GetWindowThreadProcessId(window, out processId);
        if (processId == 0) return false;
        try
        {
            using (var process = Process.GetProcessById((int)processId))
                return String.Equals(process.MainModule.FileName, executable, StringComparison.OrdinalIgnoreCase);
        }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
        catch (Win32Exception) { return false; }
    }

    private static Input Key(ushort code, uint flags = 0)
    {
        return new Input { Type = Keyboard, Data = new InputData {
            Keyboard = new KeyboardInput { VirtualKey = code, Flags = flags }
        }};
    }

    private static bool Send(IntPtr window, params Input[] keys)
    {
        return GetForegroundWindow() == window && SendInput((uint)keys.Length, keys, Marshal.SizeOf(typeof(Input))) == keys.Length;
    }

    private delegate bool WindowCallback(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder className, int capacity);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] private static extern uint SendInput(uint count, Input[] inputs, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        internal uint Type;
        internal InputData Data;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputData
    {
        [FieldOffset(0)] internal KeyboardInput Keyboard;
        [FieldOffset(0)] internal MouseInput Mouse;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeyboardInput
    {
        internal ushort VirtualKey;
        internal ushort ScanCode;
        internal uint Flags;
        internal uint Time;
        internal UIntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        internal int X;
        internal int Y;
        internal uint Data;
        internal uint Flags;
        internal uint Time;
        internal UIntPtr ExtraInfo;
    }
}
