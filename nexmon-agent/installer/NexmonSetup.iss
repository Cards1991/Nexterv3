; =========================================================================
; Script Inno Setup — NEXMON Agent v1.0
; Monitoramento de Estações Corporativas (Nexter)
; =========================================================================

[Setup]
AppId={{8F9E4A12-3D7B-4B61-9A2E-1C5B7E809101}
AppName=NEXMON Agent - Monitoramento de Estações (Nexter)
AppVersion=1.0.0
AppPublisher=Calçados Crival - Sistema Nexter
AppPublisherURL=https://nexterv3.vercel.app/login.html
DefaultDirName={autopf}\NexmonAgent
DefaultGroupName=Nexter NEXMON
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..\assets\nexmon
OutputBaseFilename=NexmonSetup_Inno
Compression=lzma
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Files]
Source: "..\..\assets\nexmon\NexmonAgent.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\assets\nexmon\NexmonSetup.exe"; DestDir: "{app}"; Flags: ignoreversion

[INI]
; Cria o atalho "Nexter" na Área de Trabalho abrindo no navegador padrão (Seção 7 da O.D.)
Filename: "{autodesktop}\Nexter.url"; Section: "InternetShortcut"; Key: "URL"; String: "https://nexterv3.vercel.app/login.html"

[Run]
; Abre o configurador de vinculação segura da estação e registro do serviço Windows
Filename: "{app}\NexmonSetup.exe"; Description: "Vincular estação ao Firebase e iniciar serviço NEXMON Agent"; Flags: nowait postinstall skipifsilent runascurrentuser

[UninstallRun]
Filename: "sc.exe"; Parameters: "stop NexmonAgentService"; Flags: runhidden
Filename: "sc.exe"; Parameters: "delete NexmonAgentService"; Flags: runhidden

