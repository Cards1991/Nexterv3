import Foundation // Importa tipos básicos do ecossistema Apple (String, Timer, DispatchQueue)
import AVFoundation // Importa o framework oficial da Apple para controle de hardware de câmera no iPhone (AVCaptureSession)
import UIKit // Importa UIApplication para manter a tela acesa durante a pré-visualização ativa

// ============================================================================
// ARQUIVO: IOSCameraSessionManager.swift — CONTROLE DE CÂMERA IPHONE (AVFOUNDATION)
// OBJETIVO: Gerenciar a captura das câmeras Frontal e Traseira no iPhone via
//           AVFoundation, exigir consentimento explícito por sessão, respeitar
//           o indicador verde de privacidade do iOS (Dynamic Island / Status Bar)
//           e encerrar automaticamente a sessão quando a autorização expirar.
// ============================================================================

final class IOSCameraSessionManager: NSObject, ObservableObject { // Declara o gerenciador observável pela interface SwiftUI

    @Published var isStreamingActive: Bool = false // Publica para a tela se a câmera está atualmente transmitindo
    @Published var currentCameraFacing: String = "rear" // Publica qual lente está ativa ("rear" = traseira, "front" = frontal)
    @Published var activeSessionId: String = "" // Publica o identificador da sessão autorizada em andamento

    @Published var hasPendingConsentRequest: Bool = false // Controla a exibição do alerta de autorização na tela do iPhone
    @Published var pendingSessionId: String = "" // Guarda o ID da sessão que aguarda resposta do proprietário
    @Published var pendingAdminName: String = "" // Guarda o nome do Administrador que solicitou a sessão
    @Published var pendingCameraFacing: String = "rear" // Guarda a lente solicitada pelo Administrador
    @Published var pendingMaxDurationSeconds: Int = 900 // Guarda o tempo máximo da autorização (padrão: 900s = 15 minutos)

    private let captureSession = AVCaptureSession() // Instância nativa do AVFoundation que controla o sensor da câmera do iPhone
    private var expirationTimer: Timer? = null // Temporizador que desliga a câmera automaticamente quando a autorização expira

    func requestIosCameraPermissionIfNeeded() { // Solicita a permissão oficial de câmera do sistema operacional iOS
        let status = AVCaptureDevice.authorizationStatus(for: .video) // Consulta o estado atual da permissão de vídeo no iPhone
        if status == .notDetermined { // Se o usuário ainda não respondeu ao pedido do sistema iOS
            AVCaptureDevice.requestAccess(for: .video) { _ in } // Exibe o diálogo nativo do iOS (usando a mensagem do Info.plist)
        } // Fecha o bloco condicional
    } // Fecha o método requestIosCameraPermissionIfNeeded

    func receiveSessionRequest( // Método chamado quando chega uma solicitação de sessão (via Wi-Fi Local Modo A ou Internet Modo B)
        sessionId: String, // Identificador único da sessão
        adminName: String, // Nome do Administrador responsável
        cameraFacing: String, // Câmera solicitada ("front" ou "rear")
        maxDurationSeconds: Int // Validade máxima da autorização em segundos
    ) { // Abre o método receiveSessionRequest
        DispatchQueue.main.async { // Executa na thread principal do iOS para atualizar a tela imediatamente
            self.pendingSessionId = sessionId // Armazena o ID da sessão solicitada
            self.pendingAdminName = adminName // Armazena o nome do Administrador solicitante
            self.pendingCameraFacing = cameraFacing // Armazena a câmera solicitada
            self.pendingMaxDurationSeconds = maxDurationSeconds // Armazena o tempo de expiração da autorização
            self.hasPendingConsentRequest = true // Dispara o alerta modal na tela do iPhone pedindo autorização do usuário
        } // Fecha o bloco DispatchQueue.main.async
    } // Fecha o método receiveSessionRequest

    func approvePendingSession() { // Executado exclusivamente quando o proprietário toca em "AUTORIZAR SESSÃO" no iPhone
        activeSessionId = pendingSessionId // Promove o ID pendente para sessão ativa
        currentCameraFacing = pendingCameraFacing // Define a câmera inicial autorizada
        hasPendingConsentRequest = false // Fecha o modal de solicitação
        isStreamingActive = true // Atualiza o estado para exibir a tarja de câmera ativa e o botão de parada imediata

        UIApplication.shared.isIdleTimerDisabled = true // Mantém a tela do iPhone visível enquanto a câmera estiver transmitindo
        configureAndStartAVCaptureSession(facing: currentCameraFacing) // Liga o sensor físico da câmera via AVFoundation (ativando o ponto verde do iOS)
        scheduleAutomaticExpiration(seconds: pendingMaxDurationSeconds) // Agenda o desligamento automático quando a autorização expirar
    } // Fecha o método approvePendingSession

    func rejectPendingSession() { // Executado quando o proprietário toca em "RECUSAR" no iPhone
        hasPendingConsentRequest = false // Fecha o alerta de solicitação
        pendingSessionId = "" // Limpa o ID pendente
        isStreamingActive = false // Garante que a câmera permanece 100% desligada
    } // Fecha o método rejectPendingSession

    func switchCamera(facing: String) { // Alterna entre a câmera frontal e a câmera traseira do iPhone durante uma sessão autorizada
        guard isStreamingActive else { return } // Impede qualquer ativação de lente se não houver sessão autorizada em andamento
        DispatchQueue.main.async { // Atualiza na thread principal
            self.currentCameraFacing = (facing == "front") ? "front" : "rear" // Atualiza o estado da câmera ("front" ou "rear")
            self.configureAndStartAVCaptureSession(facing: self.currentCameraFacing) // Reconfigura a entrada do AVCaptureSession com a nova lente
        } // Fecha o DispatchQueue.main.async
    } // Fecha o método switchCamera

    private func configureAndStartAVCaptureSession(facing: String) { // Configura o hardware de câmera do iPhone usando AVFoundation
        captureSession.beginConfiguration() // Inicia transação de configuração do AVCaptureSession
        captureSession.sessionPreset = .hd1280x720 // Define resolução HD fluida para transmissão WebRTC local ou remota

        captureSession.inputs.forEach { input in // Percorre entradas de câmera anteriores, se existirem
            captureSession.removeInput(input) // Remove a entrada anterior antes de conectar a nova lente (frontal/traseira)
        } // Fecha limpeza de entradas

        let desiredPosition: AVCaptureDevice.Position = (facing == "front") ? .front : .back // Seleciona posição física frontal (.front) ou traseira (.back)
        if let cameraDevice = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: desiredPosition), // Busca a lente oficial do iPhone
           let deviceInput = try? AVCaptureDeviceInput(device: cameraDevice), // Cria o fluxo de entrada a partir da lente selecionada
           captureSession.canAddInput(deviceInput) { // Verifica se a sessão aceita a entrada
            captureSession.addInput(deviceInput) // Conecta a câmera escolhida à sessão de captura
        } // Fecha configuração da lente

        captureSession.commitConfiguration() // Aplica a configuração no hardware do iPhone

        if !captureSession.isRunning { // Se a sessão de captura ainda não estiver em execução
            DispatchQueue.global(qos: .userInitiated).async { // Inicia o hardware de câmera em fila dedicada (boas práticas da Apple)
                self.captureSession.startRunning() // Liga a câmera (o iOS exibe automaticamente o indicador verde na barra de status / Dynamic Island)
            } // Fecha DispatchQueue.global
        } // Fecha verificação isRunning
    } // Fecha o método configureAndStartAVCaptureSession

    private func scheduleAutomaticExpiration(seconds: Int) { // Agenda o encerramento automático quando a autorização expirar (Seção 2.2)
        expirationTimer?.invalidate() // Cancela qualquer timer anterior
        expirationTimer = Timer.scheduledTimer(withTimeInterval: TimeInterval(seconds), repeats: false) { [weak self] _ in // Cria timer único
            self?.stopSessionImmediately(reason: "authorization_expired") // Desliga a câmera imediatamente quando o tempo autorizado acaba
        } // Fecha criação do Timer
    } // Fecha o método scheduleAutomaticExpiration

    func stopSessionImmediately(reason: String) { // Desliga imediatamente o sensor da câmera do iPhone e encerra a sessão
        DispatchQueue.main.async { // Executa na thread principal
            self.expirationTimer?.invalidate() // Cancela o timer de expiração
            self.expirationTimer = null // Limpa referência do timer
            self.isStreamingActive = false // Atualiza a interface para o estado "CÂMERA DESATIVADA"
            self.activeSessionId = "" // Limpa o ID da sessão encerrada
            UIApplication.shared.isIdleTimerDisabled = false // Restaura o bloqueio normal de tela do iPhone

            if self.captureSession.isRunning { // Verifica se o sensor da câmera estava ligado
                self.captureSession.stopRunning() // Desliga o sensor físico da câmera imediatamente (apagando o indicador verde do iOS)
            } // Fecha o if isRunning
        } // Fecha o DispatchQueue.main.async
    } // Fecha o método stopSessionImmediately
} // Fecha a classe IOSCameraSessionManager

