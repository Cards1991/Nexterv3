// =========================================================================
// NEXMON Agent v1.0 — Windows Service & Worker
// Monitoramento Técnico e Operacional de Estações Corporativas (Windows 10/11)
// Conformidade LGPD: Sem captura de conteúdo digitado, senhas, telas ou áudio.
// =========================================================================

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace NexmonAgent
{
    public class AgentConfig
    {
        public string v { get; set; }
        public string projectId { get; set; }
        public string apiKey { get; set; }
        public string deviceId { get; set; }
        public string agentAuthUid { get; set; }
        public string deviceEmail { get; set; }
        public string deviceSecret { get; set; }
        public string enrollmentTokenHash { get; set; }
    }

    public class NexmonWindowsService : ServiceBase
    {
        public const string AgentVersion = "1.0.0";
        private Thread _workerThread;
        private volatile bool _stopping = false;

        private string _configPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "Nexmon", "agent-config.json"
        );
        private string _logDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "Nexmon", "logs"
        );

        private AgentConfig _config;
        private string _idToken = null;
        private DateTime _tokenExpiresAt = DateTime.MinValue;

        private long _totalActiveSeconds = 0;
        private long _totalIdleSeconds = 0;
        private string _lastApp = "";
        private DateTime _lastAppStart = DateTime.UtcNow;
        private int _consecutiveFailures = 0; // Contador de falhas consecutivas de comunicação
        private KeyboardActivityAuditor _keyboardAuditor = new KeyboardActivityAuditor(); // Motor de auditoria estatística de teclado (LGPD)

        [StructLayout(LayoutKind.Sequential)]
        struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        [DllImport("user32.dll")]
        static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        public NexmonWindowsService()
        {
            this.ServiceName = "NexmonAgentService";
            this.CanStop = true;
            this.CanPauseAndContinue = false;
            this.AutoLog = true;
        }

        public static void Main(string[] args)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;

            var service = new NexmonWindowsService();
            if (Environment.UserInteractive || (args != null && args.Length > 0 && (args[0] == "--console" || args[0] == "--test-once")))
            {
                bool once = args != null && args.Length > 0 && args[0] == "--test-once";
                service.RunInteractive(once);
            }
            else
            {
                ServiceBase.Run(service);
            }
        }

        protected override void OnStart(string[] args)
        {
            _stopping = false;
            _workerThread = new Thread(WorkerLoop) { IsBackground = true };
            _workerThread.Start();
        }

        protected override void OnStop()
        {
            _stopping = true;
            try
            {
                SendOfflineEvent();
            }
            catch { }
            if (_workerThread != null && _workerThread.IsAlive)
            {
                _workerThread.Join(4000);
            }
        }

        public void RunInteractive(bool singleIteration)
        {
            Log("Iniciando NEXMON Agent v" + AgentVersion + " em modo interativo...");
            if (!LoadConfiguration())
            {
                Log("ERRO: Configuração ausente ou inválida em " + _configPath);
                Environment.ExitCode = 2;
                return;
            }

            if (singleIteration)
            {
                bool ok = ExecuteHeartbeatCycle(true);
                Environment.ExitCode = ok ? 0 : 1;
                return;
            }

            WorkerLoop();
        }

        private void WorkerLoop()
        {
            Log("Serviço NEXMON Agent v" + AgentVersion + " iniciado.");
            if (!LoadConfiguration())
            {
                Log("ERRO CRÍTICO: Arquivo agent-config.json não encontrado em " + _configPath);
                return;
            }

            bool isFirstCycle = true;

            while (!_stopping)
            {
                int sleepSeconds = 60;
                try
                {
                    // Coleta métricas de atividade/inatividade a cada ciclo sem capturar conteúdo digitado
                    SampleActivityAndForegroundApp(60);

                    bool ok = ExecuteHeartbeatCycle(isFirstCycle);
                    if (ok)
                    {
                        isFirstCycle = false;
                        _consecutiveFailures = 0;
                    }
                    else
                    {
                        _consecutiveFailures++;
                        sleepSeconds = Math.Min(300, 30 * _consecutiveFailures);
                    }
                }
                catch (Exception ex)
                {
                    _consecutiveFailures++;
                    Log("Exceção no loop principal: " + ex.Message);
                    sleepSeconds = Math.Min(300, 30 * _consecutiveFailures);
                }

                for (int i = 0; i < sleepSeconds * 5 && !_stopping; i++) // Executa amostragem estatística a cada 200ms durante o ciclo
                { // Abre laço de amostragem
                    _keyboardAuditor.SampleInputPulse(200); // Mede pulso de entrada sem capturar caracteres ou senhas
                    Thread.Sleep(200); // Aguarda 200 milissegundos até a próxima leitura estatística
                } // Fecha laço de amostragem
            }
        }

        private bool LoadConfiguration()
        {
            try
            {
                if (!File.Exists(_configPath)) return false;
                string json = File.ReadAllText(_configPath, Encoding.UTF8);
                var serializer = new JavaScriptSerializer();
                _config = serializer.Deserialize<AgentConfig>(json);
                return _config != null && !string.IsNullOrEmpty(_config.deviceId) && !string.IsNullOrEmpty(_config.apiKey);
            }
            catch (Exception ex)
            {
                Log("Erro ao ler agent-config.json: " + ex.Message);
                return false;
            }
        }

        private bool EnsureAuthenticated()
        {
            if (!string.IsNullOrEmpty(_idToken) && DateTime.UtcNow < _tokenExpiresAt)
            {
                return true;
            }

            try
            {
                string url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + _config.apiKey;
                var serializer = new JavaScriptSerializer();
                string payload = serializer.Serialize(new Dictionary<string, object>
                {
                    { "email", _config.deviceEmail },
                    { "password", _config.deviceSecret },
                    { "returnSecureToken", true }
                });

                using (var wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    string response = wc.UploadString(url, "POST", payload);
                    var data = serializer.Deserialize<Dictionary<string, object>>(response);
                    if (data != null && data.ContainsKey("idToken"))
                    {
                        _idToken = Convert.ToString(data["idToken"]);
                        _tokenExpiresAt = DateTime.UtcNow.AddMinutes(50);
                        if (data.ContainsKey("localId"))
                        {
                            _config.agentAuthUid = Convert.ToString(data["localId"]);
                        }
                        return true;
                    }
                }
            }
            catch (Exception ex)
            {
                Log("Falha de autenticação do dispositivo no Firebase Auth: " + ex.Message);
            }
            return false;
        }

        private bool ExecuteHeartbeatCycle(bool isBootCycle)
        {
            if (!EnsureAuthenticated()) return false;

            try
            {
                string nowIso = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
                long uptimeMs = Environment.TickCount & Int32.MaxValue;
                string lastBootIso = DateTime.UtcNow.AddMilliseconds(-uptimeMs).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
                string hostname = Environment.MachineName;
                string winUser = GetActiveWindowsUser();
                string osName = GetWindowsVersionName();

                string docUrl = string.Format(
                    "https://firestore.googleapis.com/v1/projects/{0}/databases/(default)/documents/nexmon_devices/{1}?updateMask.fieldPaths=deviceId&updateMask.fieldPaths=hostname&updateMask.fieldPaths=windowsUser&updateMask.fieldPaths=operatingSystem&updateMask.fieldPaths=agentVersion&updateMask.fieldPaths=status&updateMask.fieldPaths=lastSeen&updateMask.fieldPaths=lastBoot&updateMask.fieldPaths=enrollmentStatus&updateMask.fieldPaths=agentAuthUid&updateMask.fieldPaths=enrollmentTokenHash&updateMask.fieldPaths=activeSeconds&updateMask.fieldPaths=idleSeconds&updateMask.fieldPaths=currentApp&updateMask.fieldPaths=keystrokesCount&updateMask.fieldPaths=typingFrequencyPerMin",
                    _config.projectId,
                    Uri.EscapeDataString(_config.deviceId)
                );

                if (isBootCycle)
                {
                    docUrl += "&updateMask.fieldPaths=installedAt";
                }

                var fields = new Dictionary<string, object>
                {
                    { "deviceId", FsString(_config.deviceId) },
                    { "hostname", FsString(hostname) },
                    { "windowsUser", FsString(winUser) },
                    { "operatingSystem", FsString(osName) },
                    { "agentVersion", FsString(AgentVersion) },
                    { "status", FsString("online") },
                    { "lastSeen", FsTimestamp(nowIso) },
                    { "lastBoot", FsTimestamp(lastBootIso) },
                    { "enrollmentStatus", FsString("enrolled") },
                    { "agentAuthUid", FsString(_config.agentAuthUid) },
                    { "enrollmentTokenHash", FsString(_config.enrollmentTokenHash) },
                    { "activeSeconds", FsInt(_totalActiveSeconds) },
                    { "idleSeconds", FsInt(_totalIdleSeconds) }, // Segundos acumulados de inatividade
                    { "keystrokesCount", FsInt(_keyboardAuditor.TotalSessionKeyPressCount) }, // Total numérico agregado de teclas/pulsos na sessão
                    { "currentApp", FsString(string.IsNullOrEmpty(_lastApp) ? "Desktop" : _lastApp) }
                };

                if (isBootCycle)
                {
                    fields["installedAt"] = FsTimestamp(nowIso);
                }

                KeyboardAuditSummary kbSummary = _keyboardAuditor.FlushCycleSummary(_config.deviceId, hostname, winUser); // Consolida estatísticas do ciclo atual
                fields["typingFrequencyPerMin"] = new Dictionary<string, object> { { "doubleValue", kbSummary.TypingFrequencyPerMin } }; // Grava frequência de digitação (KPM)
                _keyboardAuditor.SyncSummaryToFirestore(_config.projectId, _idToken, kbSummary); // Sincroniza registro na coleção nexmon_keyboard_audit

                var serializer = new JavaScriptSerializer();
                string body = serializer.Serialize(new Dictionary<string, object> { { "fields", fields } });

                using (var wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Headers[HttpRequestHeader.Authorization] = "Bearer " + _idToken;
                    wc.UploadString(docUrl, "PATCH", body);
                }

                // Registra evento em nexmon_activity
                SendActivityEvent(isBootCycle ? "boot" : "heartbeat", new Dictionary<string, object>
                {
                    { "hostname", FsString(hostname) },
                    { "windowsUser", FsString(winUser) },
                    { "agentVersion", FsString(AgentVersion) },
                    { "activeSeconds", FsInt(_totalActiveSeconds) },
                    { "idleSeconds", FsInt(_totalIdleSeconds) }
                });

                Log("Heartbeat enviado com sucesso para " + _config.deviceId);
                return true;
            }
            catch (WebException wex)
            {
                string detail = wex.Message;
                if (wex.Response != null)
                {
                    using (var sr = new StreamReader(wex.Response.GetResponseStream()))
                    {
                        detail += " | " + sr.ReadToEnd();
                    }
                }
                Log("Falha ao comunicar com Firestore: " + detail);
                return false;
            }
            catch (Exception ex)
            {
                Log("Erro inesperado no ciclo de heartbeat: " + ex.Message);
                return false;
            }
        }

        private void SendActivityEvent(string eventType, Dictionary<string, object> metadataFields)
        {
            try
            {
                string nowIso = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
                string url = string.Format(
                    "https://firestore.googleapis.com/v1/projects/{0}/databases/(default)/documents/nexmon_activity",
                    _config.projectId
                );

                var docFields = new Dictionary<string, object>
                {
                    { "deviceId", FsString(_config.deviceId) },
                    { "eventType", FsString(eventType) },
                    { "timestamp", FsTimestamp(nowIso) },
                    { "metadata", new Dictionary<string, object> {
                        { "mapValue", new Dictionary<string, object> { { "fields", metadataFields } } }
                    }}
                };

                var serializer = new JavaScriptSerializer();
                string body = serializer.Serialize(new Dictionary<string, object> { { "fields", docFields } });

                using (var wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Headers[HttpRequestHeader.Authorization] = "Bearer " + _idToken;
                    wc.UploadString(url, "POST", body);
                }
            }
            catch (Exception ex)
            {
                Log("Aviso ao gravar nexmon_activity: " + ex.Message);
            }
        }

        private void SendAppUsageEvent(string appName, DateTime startedAtUtc, DateTime endedAtUtc)
        {
            int duration = (int)Math.Max(1, (endedAtUtc - startedAtUtc).TotalSeconds);
            if (duration < 5) return;

            try
            {
                string url = string.Format(
                    "https://firestore.googleapis.com/v1/projects/{0}/databases/(default)/documents/nexmon_app_usage",
                    _config.projectId
                );

                var docFields = new Dictionary<string, object>
                {
                    { "deviceId", FsString(_config.deviceId) },
                    { "applicationName", FsString(appName) },
                    { "startedAt", FsString(startedAtUtc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")) },
                    { "endedAt", FsString(endedAtUtc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")) },
                    { "durationSeconds", FsInt(duration) }
                };

                var serializer = new JavaScriptSerializer();
                string body = serializer.Serialize(new Dictionary<string, object> { { "fields", docFields } });

                using (var wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Headers[HttpRequestHeader.Authorization] = "Bearer " + _idToken;
                    wc.UploadString(url, "POST", body);
                }
            }
            catch (Exception ex)
            {
                Log("Aviso ao gravar nexmon_app_usage: " + ex.Message);
            }
        }

        private void SendOfflineEvent()
        {
            if (_config == null || string.IsNullOrEmpty(_idToken)) return;
            SendActivityEvent("offline", new Dictionary<string, object>
            {
                { "reason", FsString("service_stop") }
            });
        }

        private void SampleActivityAndForegroundApp(int intervalSeconds)
        {
            try
            {
                LASTINPUTINFO lii = new LASTINPUTINFO();
                lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
                if (GetLastInputInfo(ref lii))
                {
                    uint idleMs = (uint)Environment.TickCount - lii.dwTime;
                    if (idleMs < 60000)
                        _totalActiveSeconds += intervalSeconds;
                    else
                        _totalIdleSeconds += intervalSeconds;
                }
                else
                {
                    _totalActiveSeconds += intervalSeconds;
                }

                IntPtr hwnd = GetForegroundWindow();
                if (hwnd != IntPtr.Zero)
                {
                    uint pid;
                    GetWindowThreadProcessId(hwnd, out pid);
                    if (pid > 0)
                    {
                        using (var proc = Process.GetProcessById((int)pid))
                        {
                            string currentProcName = proc.ProcessName;
                            if (!string.IsNullOrEmpty(currentProcName) && currentProcName != _lastApp)
                            {
                                if (!string.IsNullOrEmpty(_lastApp))
                                {
                                    SendAppUsageEvent(_lastApp, _lastAppStart, DateTime.UtcNow);
                                }
                                _lastApp = currentProcName;
                                _lastAppStart = DateTime.UtcNow;
                            }
                        }
                    }
                }
            }
            catch { }
        }

        private string GetActiveWindowsUser()
        {
            try
            {
                foreach (var p in Process.GetProcessesByName("explorer"))
                {
                    return Environment.UserDomainName + "\\" + Environment.UserName;
                }
            }
            catch { }
            return Environment.UserDomainName + "\\" + Environment.UserName;
        }

        private string GetWindowsVersionName()
        {
            try
            {
                using (var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion"))
                {
                    if (key != null)
                    {
                        string prod = Convert.ToString(key.GetValue("ProductName", "Windows 10/11"));
                        string build = Convert.ToString(key.GetValue("CurrentBuild", ""));
                        return prod + (string.IsNullOrEmpty(build) ? "" : " (Build " + build + ")");
                    }
                }
            }
            catch { }
            return Environment.OSVersion.VersionString;
        }

        private Dictionary<string, object> FsString(string val)
        {
            return new Dictionary<string, object> { { "stringValue", val ?? "" } };
        }

        private Dictionary<string, object> FsInt(long val)
        {
            return new Dictionary<string, object> { { "integerValue", val.ToString() } };
        }

        private Dictionary<string, object> FsTimestamp(string isoUtc)
        {
            return new Dictionary<string, object> { { "timestampValue", isoUtc } };
        }

        private void Log(string msg)
        {
            try
            {
                if (!Directory.Exists(_logDir)) Directory.CreateDirectory(_logDir);
                string line = string.Format("[{0:yyyy-MM-dd HH:mm:ss}] {1}{2}", DateTime.Now, msg, Environment.NewLine);
                File.AppendAllText(Path.Combine(_logDir, "nexmon-agent.log"), line, Encoding.UTF8);
                if (Environment.UserInteractive) Console.Write(line);
            }
            catch { }
        }
    }
}

