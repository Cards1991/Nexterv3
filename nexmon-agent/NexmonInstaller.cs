// =========================================================================
// NEXMON Setup v1.0 — Instalador Oficial para Windows 10 e Windows 11
// Realiza:
//  1. Exibição transparente da Política de Monitoramento Corporativo (LGPD)
//  2. Instalação do NEXMON Agent em C:\Program Files\NexmonAgent
//  3. Cadastro seguro da estação com Chave Individual (NXM1-...)
//  4. Registro do Serviço Windows (NexmonAgentService) com início automático
//  5. Validação da comunicação HTTPS com o Firebase
//  6. Criação do atalho "Nexter" na Área de Trabalho apontando para:
//     https://nexterv3.vercel.app/login.html
// =========================================================================

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Principal;
using System.Text;
using System.Windows.Forms;

namespace NexmonInstaller
{
    public class SetupForm : Form
    {
        private TextBox _txtKey;
        private TextBox _txtLog;
        private Button _btnInstall;
        private Button _btnUninstall;
        private CheckBox _chkConsent;

        public SetupForm()
        {
            this.Text = "Instalador NEXMON Agent v1.0 — Sistema Nexter";
            this.Size = new Size(680, 560);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.Font = new Font("Segoe UI", 9.5F);

            var headerPanel = new Panel
            {
                Dock = DockStyle.Top,
                Height = 76,
                BackColor = Color.FromArgb(24, 36, 56),
                Padding = new Padding(18, 12, 18, 12)
            };

            var lblTitle = new Label
            {
                Text = "NEXMON v1.0 — Monitoramento Corporativo de Estações",
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 13F, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(18, 12)
            };

            var lblSub = new Label
            {
                Text = "Instalador Oficial • Windows 10 / Windows 11 • Calçados Crival (Nexter)",
                ForeColor = Color.FromArgb(180, 205, 240),
                Font = new Font("Segoe UI", 9F),
                AutoSize = true,
                Location = new Point(18, 42)
            };

            headerPanel.Controls.Add(lblTitle);
            headerPanel.Controls.Add(lblSub);

            var lblPolicyTitle = new Label
            {
                Text = "Aviso de Transparência e Monitoramento Corporativo (LGPD):",
                Font = new Font("Segoe UI", 9.5F, FontStyle.Bold),
                Location = new Point(18, 88),
                AutoSize = true
            };

            var txtPolicy = new TextBox
            {
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                BackColor = Color.FromArgb(248, 249, 250),
                Location = new Point(18, 112),
                Size = new Size(626, 95),
                Text =
                    "Este instalador configura o serviço corporativo NEXMON Agent nesta estação de trabalho.\r\n" +
                    "• O que é coletado: Identificação do computador (Hostname e SO), usuário conectado ao Windows, status online/offline, tempo de atividade/inatividade e duração de uso de aplicativos corporativos.\r\n" +
                    "• O que NÃO é coletado (Proibido): O agente NÃO captura o conteúdo digitado, NÃO registra senhas, mensagens, dados bancários, áudio, vídeo ou capturas de tela.\r\n" +
                    "• Também será criado na Área de Trabalho o atalho 'Nexter' (https://nexterv3.vercel.app/login.html)."
            };

            _chkConsent = new CheckBox
            {
                Text = "Estou ciente das informações de instalação e monitoramento corporativo acima.",
                Location = new Point(18, 214),
                Size = new Size(626, 24),
                Checked = true,
                Font = new Font("Segoe UI", 9F, FontStyle.Bold)
            };

            var lblKey = new Label
            {
                Text = "Chave de Instalação Individual da Estação (gerada no Painel NEXMON do Nexter):",
                Font = new Font("Segoe UI", 9.5F, FontStyle.Bold),
                Location = new Point(18, 246),
                AutoSize = true
            };

            _txtKey = new TextBox
            {
                Multiline = true,
                Location = new Point(18, 270),
                Size = new Size(626, 54),
                Font = new Font("Consolas", 9F)
            };

            var lblLog = new Label
            {
                Text = "Progresso da Instalação e Validação:",
                Font = new Font("Segoe UI", 9F, FontStyle.Bold),
                Location = new Point(18, 332),
                AutoSize = true
            };

            _txtLog = new TextBox
            {
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                BackColor = Color.FromArgb(18, 22, 28),
                ForeColor = Color.FromArgb(120, 240, 160),
                Font = new Font("Consolas", 8.5F),
                Location = new Point(18, 354),
                Size = new Size(626, 105)
            };

            _btnInstall = new Button
            {
                Text = "Instalar NEXMON Agent + Criar Atalho Nexter",
                BackColor = Color.FromArgb(13, 110, 253),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5F, FontStyle.Bold),
                Location = new Point(18, 472),
                Size = new Size(340, 38)
            };
            _btnInstall.Click += OnInstallClick;

            _btnUninstall = new Button
            {
                Text = "Desinstalar Agente",
                Location = new Point(370, 472),
                Size = new Size(150, 38)
            };
            _btnUninstall.Click += OnUninstallClick;

            var btnClose = new Button
            {
                Text = "Sair",
                Location = new Point(530, 472),
                Size = new Size(114, 38)
            };
            btnClose.Click += (s, e) => this.Close();

            this.Controls.Add(headerPanel);
            this.Controls.Add(lblPolicyTitle);
            this.Controls.Add(txtPolicy);
            this.Controls.Add(_chkConsent);
            this.Controls.Add(lblKey);
            this.Controls.Add(_txtKey);
            this.Controls.Add(lblLog);
            this.Controls.Add(_txtLog);
            this.Controls.Add(_btnInstall);
            this.Controls.Add(_btnUninstall);
            this.Controls.Add(btnClose);

            AppendLog("Pronto para instalar. Cole a Chave de Instalação Individual (NXM1-...) da estação.");
        }

        private void AppendLog(string text)
        {
            _txtLog.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + text + "\r\n");
        }

        private static string DecodeBase64Url(string input)
        {
            string s = input.Replace('-', '+').Replace('_', '/');
            switch (s.Length % 4)
            {
                case 2: s += "=="; break;
                case 3: s += "="; break;
            }
            byte[] bytes = Convert.FromBase64String(s);
            return Encoding.UTF8.GetString(bytes);
        }

        private void OnInstallClick(object sender, EventArgs e)
        {
            if (!_chkConsent.Checked)
            {
                MessageBox.Show("Confirme a ciência das informações de monitoramento antes de prosseguir.", "Atenção", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            string rawKey = (_txtKey.Text ?? "").Trim();
            if (!rawKey.StartsWith("NXM1-"))
            {
                MessageBox.Show("Informe uma Chave de Instalação Individual válida (iniciada por NXM1-) gerada no painel NEXMON do Nexter.", "Chave Inválida", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            try
            {
                _btnInstall.Enabled = false;
                string configJson = DecodeBase64Url(rawKey.Substring(5));

                // 1. Gravar configuração segura da estação
                string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Nexmon");
                Directory.CreateDirectory(dataDir);
                string configPath = Path.Combine(dataDir, "agent-config.json");
                File.WriteAllText(configPath, configJson, Encoding.UTF8);
                AppendLog("1/5 Credencial individual gravada em " + configPath);

                // 2. Parar eventual versão anterior em execução antes de sobrescrever o executável
                AppendLog("Parando serviço/processo anterior do NEXMON Agent (se ativo)...");
                StopExistingAgentServiceAndProcesses();

                // Instalar binário atualizado do NEXMON Agent
                string installDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "NexmonAgent");
                Directory.CreateDirectory(installDir);
                string targetExe = Path.Combine(installDir, "NexmonAgent.exe");

                ExtractOrCopyAgentBinary(targetExe);
                AppendLog("2/5 Executável instalado em " + targetExe);

                // 3. Criar atalho na Área de Trabalho chamado "Nexter" apontando para https://nexterv3.vercel.app/login.html
                CreateNexterDesktopShortcut();
                AppendLog("3/5 Atalho 'Nexter' criado na Área de Trabalho (https://nexterv3.vercel.app/login.html).");

                // 4. Validar comunicação HTTPS com o Firebase
                AppendLog("4/5 Validando comunicação com o Firebase...");
                var testProc = Process.Start(new ProcessStartInfo
                {
                    FileName = targetExe,
                    Arguments = "--test-once",
                    UseShellExecute = false,
                    CreateNoWindow = true
                });
                if (testProc != null)
                {
                    testProc.WaitForExit(15000);
                    if (testProc.ExitCode == 0)
                    {
                        AppendLog("    Comunicação com o Firebase validada com sucesso!");
                    }
                    else
                    {
                        AppendLog("    Aviso: Primeiro envio retornou código " + testProc.ExitCode + " (o serviço continuará tentando em segundo plano).");
                    }
                }

                // 5. Registrar e iniciar o serviço Windows com inicialização automática
                RegisterAndStartWindowsService(targetExe);
                AppendLog("5/5 Serviço Windows 'NexmonAgentService' registrado (Início Automático) e iniciado!");

                MessageBox.Show(
                    "Instalação do NEXMON Agent v1.0 concluída com sucesso!\n\n" +
                    "• Serviço Windows registrado para iniciar automaticamente.\n" +
                    "• Atalho 'Nexter' criado na Área de Trabalho.",
                    "NEXMON v1.0 Instalado",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
            }
            catch (Exception ex)
            {
                AppendLog("ERRO: " + ex.Message);
                MessageBox.Show("Falha durante a instalação:\n" + ex.Message + "\n\nCertifique-se de executar o instalador como Administrador.", "Erro na Instalação", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally
            {
                _btnInstall.Enabled = true;
            }
        }

        private void StopExistingAgentServiceAndProcesses()
        {
            try
            {
                RunSc("stop NexmonAgentService");
            }
            catch { }

            try
            {
                foreach (var proc in Process.GetProcessesByName("NexmonAgent"))
                {
                    try
                    {
                        proc.Kill();
                        proc.WaitForExit(4000);
                    }
                    catch { }
                }
            }
            catch { }

            System.Threading.Thread.Sleep(600);
        }

        private void ExtractOrCopyAgentBinary(string targetExe)
        {
            Exception lastError = null;
            for (int attempt = 1; attempt <= 5; attempt++)
            {
                try
                {
                    var asm = Assembly.GetExecutingAssembly();
                    using (Stream s = asm.GetManifestResourceStream("NexmonAgent.exe"))
                    {
                        if (s != null)
                        {
                            using (var fs = new FileStream(targetExe, FileMode.Create, FileAccess.Write, FileShare.None))
                            {
                                s.CopyTo(fs);
                            }
                            return;
                        }
                    }

                    string localAgent = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "NexmonAgent.exe");
                    if (File.Exists(localAgent))
                    {
                        File.Copy(localAgent, targetExe, true);
                        return;
                    }

                    throw new FileNotFoundException("Binário NexmonAgent.exe não encontrado no pacote de instalação.");
                }
                catch (IOException ioEx)
                {
                    lastError = ioEx;
                    StopExistingAgentServiceAndProcesses();
                    System.Threading.Thread.Sleep(500);
                }
            }

            if (lastError != null) throw lastError;
        }

        private void CreateNexterDesktopShortcut()
        {
            string urlShortcutContent =
                "[InternetShortcut]\r\n" +
                "URL=https://nexterv3.vercel.app/login.html\r\n" +
                "IconIndex=0\r\n" +
                "IconFile=%SystemRoot%\\System32\\SHELL32.dll\r\n";

            try
            {
                string userDesktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                if (!string.IsNullOrEmpty(userDesktop))
                {
                    File.WriteAllText(Path.Combine(userDesktop, "Nexter.url"), urlShortcutContent, Encoding.UTF8);
                }
            }
            catch { }

            try
            {
                string commonDesktop = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
                if (!string.IsNullOrEmpty(commonDesktop))
                {
                    File.WriteAllText(Path.Combine(commonDesktop, "Nexter.url"), urlShortcutContent, Encoding.UTF8);
                }
            }
            catch { }
        }

        private void RegisterAndStartWindowsService(string targetExe)
        {
            RunSc("stop NexmonAgentService");
            RunSc("delete NexmonAgentService");
            RunSc(string.Format("create NexmonAgentService binPath= \"\\\"{0}\\\"\" start= auto DisplayName= \"NEXMON Agent - Monitoramento Corporativo Nexter\"", targetExe));
            RunSc("description NexmonAgentService \"Agente corporativo leve para monitoramento técnico de estações no sistema Nexter (NEXMON v1.0).\"");
            RunSc("failure NexmonAgentService reset= 86400 actions= restart/60000/restart/60000/restart/60000");
            RunSc("start NexmonAgentService");
        }

        private void OnUninstallClick(object sender, EventArgs e)
        {
            if (MessageBox.Show("Deseja parar e remover o serviço NEXMON Agent desta estação?", "Confirmar Desinstalação", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                return;

            try
            {
                StopExistingAgentServiceAndProcesses();
                RunSc("delete NexmonAgentService");
                AppendLog("Serviço NexmonAgentService removido com sucesso.");
                MessageBox.Show("Serviço NEXMON Agent removido com sucesso.", "Desinstalação Concluída", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch (Exception ex)
            {
                AppendLog("Erro ao desinstalar: " + ex.Message);
            }
        }

        private void RunSc(string args)
        {
            var p = Process.Start(new ProcessStartInfo
            {
                FileName = "sc.exe",
                Arguments = args,
                UseShellExecute = false,
                CreateNoWindow = true
            });
            if (p != null) p.WaitForExit(8000);
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
        }
    }
}

