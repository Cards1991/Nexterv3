import Foundation // Importa utilitários fundamentais do sistema operacional iOS
import Network // Importa o Network.framework nativo da Apple (NWListener, NWConnection) para comunicação local em Wi-Fi

// ============================================================================
// ARQUIVO: IOSLocalWifiSignalingServer.swift — MODO A (REDE WI-FI LOCAL IPHONE)
// OBJETIVO: Permitir comunicação direta entre o computador e o iPhone pela
//           mesma rede Wi-Fi local (mesmo sem internet), sem depender do
//           Firebase para transportar o vídeo, e encerrando a sessão se a
//           conexão Wi-Fi for perdida (Seção 2.3 Modo A e Seção 6 da O.D.).
// ============================================================================

final class IOSLocalWifiSignalingServer: ObservableObject { // Declara o servidor local Wi-Fi observável pela interface do iPhone

    @Published var localWifiIpAddress: String = "192.168.1.106" // Endereço IP local do iPhone exibido na tela para vinculação no Modo A
    private var listener: NWListener? = nil // Ouvinte de rede nativo da Apple (Network.framework) na porta 8765
    private var activeConnection: NWConnection? = nil // Conexão ativa com o computador do Administrador na mesma sub-rede Wi-Fi
    private weak var cameraManager: IOSCameraSessionManager? = nil // Referência ao gerenciador de câmera do iPhone

    func bindCameraManager(_ manager: IOSCameraSessionManager) { // Conecta o servidor de rede local ao gerenciador de sessão de câmera
        self.cameraManager = manager // Armazena referência fraca (weak) para evitar vazamento de memória (retain cycle)
    } // Fecha o método bindCameraManager

    func startListeningOnWifi(port: UInt16 = 8765) { // Inicia a escuta de pacotes na rede Wi-Fi local na porta 8765
        guard let nwPort = NWEndpoint.Port(rawValue: port) else { return } // Valida o número da porta TCP local

        let parameters = NWParameters.tcp // Define protocolo TCP confiável na sub-rede local
        parameters.includePeerToPeer = true // Habilita descoberta direta Peer-to-Peer / Bonjour na mesma rede Wi-Fi

        do { // Inicia criação segura do NWListener da Apple
            listener = try NWListener(using: parameters, on: nwPort) // Instancia o ouvinte na porta 8765
            listener?.service = NWListener.Service(name: "NEXMON-iPhone", type: "_nexmoncam._tcp") // Publica serviço Bonjour na LAN para descoberta local

            listener?.newConnectionHandler = { [weak self] connection in // Define o que fazer quando o computador do Administrador conecta na LAN
                self?.activeConnection = connection // Guarda a conexão local ativa
                self?.setupConnectionHandlers(connection) // Configura leitura de comandos e detecção de queda de rede
                connection.start(queue: .main) // Inicia a comunicação na fila principal
            } // Fecha o newConnectionHandler

            listener?.start(queue: .main) // Começa a escutar conexões na rede Wi-Fi local
        } catch { // Caso a porta não possa ser aberta
            cameraManager?.stopSessionImmediately(reason: "wifi_listener_error") // Garante que a câmera permaneça desligada
        } // Fecha o bloco do/catch
    } // Fecha o método startListeningOnWifi

    private func setupConnectionHandlers(_ connection: NWConnection) { // Monitora o estado da conexão Wi-Fi e recebe mensagens JSON
        connection.stateUpdateHandler = { [weak self] state in // Observa mudanças no estado da conexão de rede local
            switch state { // Avalia o novo estado da conexão
            case .failed(_), .cancelled: // Se a conexão Wi-Fi cair ou for interrompida (Seção 2.3 Modo A)
                self?.cameraManager?.stopSessionImmediately(reason: "connection_lost_local_wifi") // Encerra a sessão e desliga a câmera do iPhone imediatamente
            default: // Nos demais estados (.setup, .preparing, .ready)
                break // Mantém operação normal
            } // Fecha o switch de estado
        } // Fecha o stateUpdateHandler

        receiveNextMessage(on: connection) // Inicia a leitura contínua de comandos JSON vindos do computador
    } // Fecha o método setupConnectionHandlers

    private func receiveNextMessage(on connection: NWConnection) { // Lê pacotes JSON enviados pelo painel Nexter Web na rede local
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in // Recebe bytes do socket
            if let data = data, !data.isEmpty, // Verifica se chegaram dados válidos
               let rawText = String(data: data, encoding: .utf8) { // Converte os bytes recebidos para texto UTF-8
                self?.handleIncomingJsonCommand(rawText) // Processa o comando JSON enviado pelo Administrador
            } // Fecha leitura dos dados

            if error != nil || isComplete { // Se houve erro de rede ou o computador fechou a conexão
                self?.cameraManager?.stopSessionImmediately(reason: "connection_closed") // Desliga a câmera imediatamente conforme política
                return // Interrompe o laço de recepção
            } // Fecha verificação de encerramento

            self?.receiveNextMessage(on: connection) // Continua escutando o próximo comando na conexão ativa
        } // Fecha o callback de receive
    } // Fecha o método receiveNextMessage

    private func handleIncomingJsonCommand(_ rawText: String) { // Interpreta os comandos de controle recebidos na rede Wi-Fi local
        guard let jsonData = rawText.data(using: .utf8), // Converte o texto em Data
              let dict = try? JSONSerialization.jsonObject(with: jsonData) as? [String: Any], // Faz o parse para dicionário JSON
              let type = dict["type"] as? String else { return } // Lê o campo "type" do comando

        switch type { // Avalia qual operação foi solicitada pelo painel administrativo
        case "NEXMON_SESSION_REQUEST": // Solicitação para iniciar sessão de câmera
            let sessionId = dict["sessionId"] as? String ?? "SESS-IOS" // Lê o ID da sessão
            let adminName = dict["administratorName"] as? String ?? "Administrador" // Lê o nome do Administrador responsável
            let cameraFacing = dict["cameraFacing"] as? String ?? "rear" // Lê a câmera desejada ("front" ou "rear")
            let maxDuration = dict["maxDurationSeconds"] as? Int ?? 900 // Lê o tempo máximo de validade da autorização
            cameraManager?.receiveSessionRequest( // Aciona o alerta de autorização explícita na tela do iPhone
                sessionId: sessionId, // Passa o ID da sessão
                adminName: adminName, // Passa o Administrador responsável
                cameraFacing: cameraFacing, // Passa a câmera solicitada
                maxDurationSeconds: maxDuration // Passa a duração máxima
            ) // Fecha chamada ao gerenciador de câmera

        case "NEXMON_SWITCH_CAMERA": // Solicitação para alternar entre câmera frontal e traseira
            let newFacing = dict["cameraFacing"] as? String ?? "rear" // Lê a nova lente desejada
            cameraManager?.switchCamera(facing: newFacing) // Alterna a lente no AVFoundation se a sessão estiver autorizada

        case "NEXMON_END_SESSION": // Solicitação do Administrador para encerrar a sessão remotamente
            cameraManager?.stopSessionImmediately(reason: "ended_by_admin") // Desliga a câmera imediatamente no iPhone

        default: // Qualquer outro comando desconhecido
            break // Ignora com segurança
        } // Fecha o switch de comandos
    } // Fecha o método handleIncomingJsonCommand

    func sendConsentApproved(sessionId: String, cameraFacing: String) { // Envia ao computador a confirmação de que o usuário do iPhone autorizou
        let payload: [String: Any] = [ // Monta o dicionário JSON de aprovação
            "type": "USER_CONSENT_GRANTED_OFFER", // Tipo de mensagem confirmando o consentimento explícito
            "sessionId": sessionId, // ID da sessão autorizada
            "platform": "iOS", // Identifica que o dispositivo é um iPhone (iOS)
            "cameraFacing": cameraFacing, // Confirma a câmera ativa ("front" ou "rear")
            "authorizedByDeviceOwner": true // Confirma que o proprietário clicou em AUTORIZAR no iPhone
        ] // Fecha o dicionário
        sendJsonDictionary(payload) // Transmite pela rede Wi-Fi local
    } // Fecha o método sendConsentApproved

    func sendConsentRejected(sessionId: String) { // Envia ao computador o aviso de que o usuário do iPhone recusou o pedido
        let payload: [String: Any] = [ // Monta o dicionário JSON de recusa
            "type": "USER_CONSENT_REJECTED", // Indica recusa pelo usuário no aparelho
            "sessionId": sessionId, // ID da sessão recusada
            "platform": "iOS" // Identifica plataforma iOS
        ] // Fecha o dicionário
        sendJsonDictionary(payload) // Transmite pela rede Wi-Fi local
    } // Fecha o método sendConsentRejected

    func sendUserStoppedNotification() { // Envia ao computador o aviso de que o usuário tocou em "PARAR TRANSMISSÃO IMEDIATAMENTE"
        let payload: [String: Any] = [ // Monta o dicionário JSON de parada imediata
            "type": "USER_STOPPED_STREAM", // Indica interrupção imediata pelo usuário do iPhone
            "platform": "iOS" // Identifica plataforma iOS
        ] // Fecha o dicionário
        sendJsonDictionary(payload) // Transmite pela rede Wi-Fi local
    } // Fecha o método sendUserStoppedNotification

    private func sendJsonDictionary(_ dict: [String: Any]) { // Serializa um dicionário para JSON e envia pelo socket ativo na LAN
        guard let data = try? JSONSerialization.data(withJSONObject: dict) else { return } // Converte o dicionário em bytes JSON
        activeConnection?.send(content: data, completion: .contentProcessed({ _ in })) // Envia os bytes diretamente para o computador via Wi-Fi
    } // Fecha o método sendJsonDictionary
} // Fecha a classe IOSLocalWifiSignalingServer

