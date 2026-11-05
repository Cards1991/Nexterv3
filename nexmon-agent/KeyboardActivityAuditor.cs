using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;

namespace NexmonAgent
{
    public class KeyboardActivityAuditor
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetLastInputInfo(
            ref LASTINPUTINFO plii
        );

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(
            IntPtr hWnd,
            out uint processId
        );

        private readonly object _sync = new object();
        private readonly FirestoreSyncService _syncService = new FirestoreSyncService();

        private readonly HashSet<string> _sensitiveProcesses =
            new HashSet<string>(
                StringComparer.OrdinalIgnoreCase)
            {
                "LogonUI",
                "CredUIBroker",
                "consent",
                "KeePass",
                "1Password",
                "Bitwarden"
            };

        private uint _lastObservedInputTick;

        private long _cycleInputEvents;
        private long _totalSessionInputEvents;

        private long _cycleActiveMilliseconds;
        private long _cycleIdleMilliseconds;
        private long _measurementErrors;

        private DateTime _cycleStartTimeUtc =
            DateTime.UtcNow;

        private string _currentCorporateApp = "Desktop";

        private const uint IdleThresholdMs = 15000;

        public long TotalSessionInputEvents
        {
            get
            {
                lock (_sync)
                    return _totalSessionInputEvents;
            }
        }

        // Mantém compatibilidade com Program.cs
        public long TotalSessionKeyPressCount
        {
            get { return TotalSessionInputEvents; }
        }

        public void SampleInputPulse(int sampleIntervalMs)
        {
            if (sampleIntervalMs <= 0)
                return;

            lock (_sync)
            {
                try
                {
                    string foregroundApp =
                        DetectForegroundCorporateApp();

                    if (!string.IsNullOrEmpty(foregroundApp))
                        _currentCorporateApp = foregroundApp;

                    if (_sensitiveProcesses.Contains(
                        _currentCorporateApp))
                    {
                        _cycleIdleMilliseconds += sampleIntervalMs;
                        return;
                    }

                    LASTINPUTINFO info = new LASTINPUTINFO();

                    info.cbSize = (uint)Marshal.SizeOf(
                        typeof(LASTINPUTINFO));

                    if (!GetLastInputInfo(ref info))
                    {
                        _measurementErrors++;
                        return;
                    }

                    uint currentTick =
                        unchecked((uint)Environment.TickCount);

                    uint idleElapsedMs =
                        unchecked(currentTick - info.dwTime);

                    if (_lastObservedInputTick != 0 &&
                        info.dwTime != _lastObservedInputTick)
                    {
                        _cycleInputEvents++;
                        _totalSessionInputEvents++;
                    }

                    _lastObservedInputTick = info.dwTime;

                    if (idleElapsedMs <= IdleThresholdMs)
                    {
                        _cycleActiveMilliseconds +=
                            sampleIntervalMs;
                    }
                    else
                    {
                        _cycleIdleMilliseconds +=
                            sampleIntervalMs;
                    }
                }
                catch
                {
                    _measurementErrors++;
                }
            }
        }

        public KeyboardAuditSummary FlushCycleSummary(
            string deviceId,
            string hostname,
            string windowsUser)
        {
            lock (_sync)
            {
                DateTime nowUtc = DateTime.UtcNow;

                double elapsedMinutes =
                    (nowUtc - _cycleStartTimeUtc).TotalMinutes;

                double frequency = elapsedMinutes > 0
                    ? Math.Round(
                        _cycleInputEvents / elapsedMinutes, 2)
                    : 0;

                long activeSeconds =
                    _cycleActiveMilliseconds / 1000;

                long idleSeconds =
                    _cycleIdleMilliseconds / 1000;

                var summary = new KeyboardAuditSummary
                {
                    DeviceId = deviceId ?? "UNKNOWN",

                    Hostname = hostname ??
                        Environment.MachineName,

                    WindowsUser = windowsUser ??
                        Environment.UserName,

                    CorporateApp = _currentCorporateApp,

                    InputActivityEvents = _cycleInputEvents,

                    TypingFrequencyPerMin = frequency,

                    ActiveSeconds = activeSeconds,

                    IdleSeconds = idleSeconds,

                    PeriodStartIso =
                        _cycleStartTimeUtc.ToString(
                            "yyyy-MM-ddTHH:mm:ss.fffZ",
                            CultureInfo.InvariantCulture),

                    PeriodEndIso =
                        nowUtc.ToString(
                            "yyyy-MM-ddTHH:mm:ss.fffZ",
                            CultureInfo.InvariantCulture),

                    MeasurementErrors = _measurementErrors
                };

                _cycleInputEvents = 0;
                _cycleActiveMilliseconds = 0;
                _cycleIdleMilliseconds = 0;
                _measurementErrors = 0;

                _cycleStartTimeUtc = nowUtc;

                return summary;
            }
        }

        public bool SyncSummaryToFirestore(
            string projectId,
            string idToken,
            KeyboardAuditSummary summary)
        {
            return _syncService.SyncSummary(projectId, idToken, summary);
        }

        private string DetectForegroundCorporateApp()
        {
            try
            {
                IntPtr hwnd = GetForegroundWindow();

                if (hwnd == IntPtr.Zero)
                    return "Desktop";

                uint pid;

                GetWindowThreadProcessId(hwnd, out pid);

                if (pid == 0)
                    return "Desktop";

                using (Process process =
                    Process.GetProcessById((int)pid))
                {
                    return string.IsNullOrEmpty(
                        process.ProcessName)
                        ? "Desktop"
                        : process.ProcessName;
                }
            }
            catch
            {
                return "Desktop";
            }
        }
    }
}
