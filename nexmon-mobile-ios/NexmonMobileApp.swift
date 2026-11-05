import SwiftUI // Importa o framework moderno de interface declarativa da Apple para iPhone (iOS)
import AVFoundation // Importa o framework nativo de captura de câmera e vídeo da Apple

// ============================================================================
// ARQUIVO: NexmonMobileApp.swift — INTERFACE PRINCIPAL IPHONE (SWIFTUI)
// OBJETIVO: Apresentar a tela do NEXMON Mobile no iPhone, exibir o alerta de
//           consentimento explícito por sessão, mostrar a pré-visualização da
//           câmera ao vivo, manter o indicador de câmera ativa e oferecer o
//           botão vermelho de interrupção imediata pelo usuário do iPhone.
// ============================================================================

@main // Marca esta estrutura como ponto de entrada principal do aplicativo iOS
struct NexmonMobileApp: App { // Declara a estrutura principal da aplicação SwiftUI
    var body: some Scene { // Define a cena principal exibida na tela do iPhone
        WindowGroup { // Cria o grupo de janela principal do iOS
            NexmonIphoneMainView() // Carrega a view principal de controle e consentimento do usuário
        } // Fecha o WindowGroup
    } // Fecha a propriedade body
} // Fecha a estrutura NexmonMobileApp

struct NexmonIphoneMainView: View { // Declara a tela principal visível ao proprietário do iPhone
    @StateObject private var cameraManager = IOSCameraSessionManager() // Instancia e observa o gerenciador de câmera AVFoundation e sessão
    @StateObject private var localServer = IOSLocalWifiSignalingServer() // Instancia e observa o servidor Wi-Fi local (Modo A Offline)

    var body: some View { // Constrói os elementos visuais na tela do iPhone
        VStack(spacing: 16) { // Organiza os elementos verticalmente com espaçamento de 16 pontos

            // 1. Cabeçalho e Indicador Visível de Status da Câmera (Seção 3.2 da O.D.)
            Text(cameraManager.isStreamingActive // Verifica se há uma transmissão autorizada ativa no momento
                 ? "● CÂMERA ATIVA NO IPHONE (\(cameraManager.currentCameraFacing == "front" ? "Frontal" : "Traseira"))" // Texto claro quando ativa
                 : "CÂMERA DESATIVADA — Aguardando Solicitação") // Texto claro quando desligada
                .font(.headline) // Define fonte em destaque
                .foregroundColor(cameraManager.isStreamingActive ? .white : .secondary) // Define cor branca sobre fundo verde/vermelho quando ativa
                .padding(12) // Adiciona margem interna
                .frame(maxWidth: .infinity) // Ocupa toda a largura da tela do iPhone
                .background(cameraManager.isStreamingActive ? Color.green : Color.black.opacity(0.2)) // Exibe tarja verde compatível com o indicador da Dynamic Island do iOS
                .cornerRadius(10) // Arredonda as bordas do indicador

            // 2. Informação de Conectividade na Rede Wi-Fi Local (Modo A Offline)
            Text("Modo A (Wi-Fi Local iPhone): ws://\(localServer.localWifiIpAddress):8765") // Mostra o IP local do iPhone na sub-rede Wi-Fi
                .font(.caption) // Usa fonte compacta técnica
                .foregroundColor(.orange) // Destaca em laranja para facilitar a conferência pelo administrador

            // 3. Visor de Pré-visualização Ao Vivo da Câmera no iPhone (Seção 2.2 da O.D.)
            ZStack { // Empilha o visor da câmera e o aviso de câmera desligada
                RoundedRectangle(cornerRadius: 14) // Cria moldura arredondada para o visor de vídeo
                    .fill(Color.black) // Preenche o fundo de preto quando a câmera está desligada
                    .frame(height: 360) // Define altura de 360 pontos para a pré-visualização

                if cameraManager.isStreamingActive { // Somente se o usuário autorizou a sessão atual
                    Text("Pré-visualização Ao Vivo (AVCaptureVideoPreviewLayer)\nSessão: \(cameraManager.activeSessionId)") // Exibe confirmação no visor
                        .multilineTextAlignment(.center) // Centraliza o texto informativo
                        .foregroundColor(.green) // Cor verde indicando transmissão consentida
                } else { // Quando não há sessão ativa ou autorizada
                    Text("Nenhuma transmissão ativa.\nA câmera do iPhone jamais é ligada sem sua autorização na tela.") // Garantia visual de privacidade
                        .multilineTextAlignment(.center) // Centraliza o texto
                        .foregroundColor(.gray) // Cor neutra de estado inativo
                        .padding() // Margem interna
                } // Fecha condicional do visor
            } // Fecha o ZStack do visor de vídeo

            // 4. Botão para Alternar entre Câmera Frontal e Traseira (Seção 2.2)
            Button(action: { // Define ação ao tocar no botão de alternar câmera no iPhone
                let nextFacing = cameraManager.currentCameraFacing == "rear" ? "front" : "rear" // Alterna entre traseira e frontal
                cameraManager.switchCamera(facing: nextFacing) // Aplica a troca no AVCaptureSession do iOS
            }) { // Abre o layout visual do botão
                Text("Alternar Câmera do iPhone (Frontal / Traseira)") // Rótulo do botão
                    .frame(maxWidth: .infinity) // Largura total
                    .padding(12) // Espaçamento interno
                    .background(Color.blue.opacity(0.8)) // Cor azul institucional
                    .foregroundColor(.white) // Texto branco
                    .cornerRadius(8) // Bordas arredondadas
            } // Fecha o botão de alternar câmera
            .disabled(!cameraManager.isStreamingActive) // Só habilita quando há uma sessão autorizada ativa

            // 5. Botão Vermelho de Interrupção Imediata pelo Proprietário (Seção 2.2 e 3.4 da O.D.)
            if cameraManager.isStreamingActive { // Exibe o botão em destaque durante toda a transmissão
                Button(action: { // Ação executada imediatamente ao toque do usuário do iPhone
                    cameraManager.stopSessionImmediately(reason: "stopped_by_user") // Corta a captura da câmera na hora
                    localServer.sendUserStoppedNotification() // Informa o computador que o usuário encerrou a transmissão
                }) { // Abre o layout do botão de parada imediata
                    Text("PARAR TRANSMISSÃO IMEDIATAMENTE") // Texto claro e direto
                        .fontWeight(.bold) // Negrito forte
                        .frame(maxWidth: .infinity) // Largura total da tela
                        .padding(16) // Botão grande de fácil toque
                        .background(Color.red) // Cor vermelha de parada de emergência/privacidade
                        .foregroundColor(.white) // Texto branco
                        .cornerRadius(10) // Bordas arredondadas
                } // Fecha o botão de interrupção imediata
            } // Fecha condicional do botão de parada
        } // Fecha o VStack principal
        .padding() // Adiciona margem geral na tela do iPhone
        .onAppear { // Executado automaticamente quando a tela aparece no iPhone
            cameraManager.requestIosCameraPermissionIfNeeded() // Solicita a permissão oficial do iOS se ainda não concedida
            localServer.bindCameraManager(cameraManager) // Conecta o servidor Wi-Fi local ao gerenciador de câmera
            localServer.startListeningOnWifi() // Inicia a escuta na rede Wi-Fi local (Modo A Offline)
        } // Fecha o bloco onAppear
        // 6. Alerta Modal Obrigatório de Consentimento Explícito por Sessão (Seção 3.1 e 3.3 da O.D.)
        .alert(isPresented: $cameraManager.hasPendingConsentRequest) { // Exibe alerta nativo do iOS sempre que o Administrador solicita sessão
            Alert( // Constrói o alerta de confirmação transparente
                title: Text("Solicitação de Câmera — NEXMON Mobile"), // Título do pedido de autorização
                message: Text( // Detalha quem pediu, qual câmera será aberta e a validade da sessão
                    "O Administrador '\(cameraManager.pendingAdminName)' solicita acesso à " + // Identifica o administrador
                    "\(cameraManager.pendingCameraFacing == "front" ? "Câmera Frontal" : "Câmera Traseira") deste iPhone.\n\n" + // Identifica a lente
                    "• Sessão: \(cameraManager.pendingSessionId)\n" + // Identifica a sessão
                    "• O indicador verde do iOS e o botão de parar ficarão visíveis.\n\n" + // Informa os indicadores nativos da Apple
                    "Autorizar apenas para esta sessão?" // Pergunta direta ao proprietário
                ), // Fecha a mensagem do alerta
                primaryButton: .default(Text("AUTORIZAR SESSÃO")) { // Botão de aprovação pelo proprietário do iPhone
                    cameraManager.approvePendingSession() // Liga a câmera e inicia a transmissão autorizada
                    localServer.sendConsentApproved( // Confirma a autorização para o painel Nexter
                        sessionId: cameraManager.activeSessionId, // Passa o ID da sessão aprovada
                        cameraFacing: cameraManager.currentCameraFacing // Passa a câmera aprovada
                    ) // Fecha envio de aprovação
                }, // Fecha o botão primário de autorização
                secondaryButton: .cancel(Text("RECUSAR")) { // Botão de recusa pelo proprietário do iPhone
                    let rejectedId = cameraManager.pendingSessionId // Guarda o ID da sessão recusada
                    cameraManager.rejectPendingSession() // Mantém a câmera desligada
                    localServer.sendConsentRejected(sessionId: rejectedId) // Notifica o painel Nexter sobre a recusa
                } // Fecha o botão secundário de recusa
            ) // Fecha o componente Alert
        } // Fecha o modificador .alert
    } // Fecha a propriedade body
} // Fecha a estrutura NexmonIphoneMainView

