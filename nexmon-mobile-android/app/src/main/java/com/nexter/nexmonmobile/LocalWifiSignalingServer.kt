package com.nexter.nexmonmobile // Define o pacote Kotlin do aplicativo Android NEXMON Mobile

import android.content.Context // Importa a classe Context do Android
import org.json.JSONObject // Importa o parser nativo JSONObject para ler e montar mensagens de sinalização
import java.io.BufferedReader // Importa leitor de fluxo de texto para receber pacotes da rede Wi-Fi local
import java.io.InputStreamReader // Importa conversor de bytes de rede para caracteres
import java.io.PrintWriter // Importa escritor de fluxo de texto para responder ao computador na rede local
import java.net.Inet4Address // Importa validador de endereços IPv4 (ex: 192.168.1.105)
import java.net.NetworkInterface // Importa enumerador das interfaces de rede do smartphone
import java.net.ServerSocket // Importa ServerSocket TCP para escutar conexões diretas na mesma rede Wi-Fi (Modo A)
import java.net.Socket // Importa Socket de conexão ativa com o computador do Administrador
import java.util.concurrent.Executors // Importa gerenciador de threads em segundo plano para operações de rede

// ============================================================================
// ARQUIVO: LocalWifiSignalingServer.kt — COMUNICAÇÃO EM REDE LOCAL (MODO A)
// OBJETIVO: Permitir que o computador e o smartphone se comuniquem diretamente
//           pela mesma rede Wi-Fi local mesmo sem internet, sem depender do
//           Firebase para transportar o vídeo, e encerrando a sessão se a
//           conexão Wi-Fi cair (Seção 2.3 Modo A e Seção 6 da O.D.).
// ============================================================================
class LocalWifiSignalingServer( // Declara a classe do servidor local de sinalização Wi-Fi (Prioridade 1 da O.D.)
    private val port: Int = 8765, // Define a porta local padrão (8765) onde o smartphone escuta na rede Wi-Fi
    private val listener: SignalingListener // Recebe a referência da MainActivity para notificar eventos de sessão
) { // Abre o corpo da classe LocalWifiSignalingServer

    interface SignalingListener { // Declara a interface de eventos entregues para a tela do smartphone (MainActivity)
        fun onSessionRequested( // Evento disparado quando o computador pede autorização para abrir a câmera
            sessionId: String, // ID único da sessão solicitada
            administratorName: String, // Nome do Administrador responsável pela solicitação
            cameraFacing: String, // Câmera solicitada ("front" ou "rear")
            maxDurationSeconds: Int // Tempo de validade máxima da autorização em segundos
        ) // Fim da assinatura de onSessionRequested
        fun onSwitchCameraRequested(cameraFacing: String) // Evento disparado quando o Administrador alterna entre câmera frontal e traseira
        fun onSessionEndedRemotely(reason: String) // Evento disparado quando o Administrador encerra a sessão ou a rede Wi-Fi cai
    } // Fecha a interface SignalingListener

    private var serverSocket: ServerSocket? = null // Guarda o socket servidor que escuta na porta local do Wi-Fi
    private var activeClientSocket: Socket? = null // Guarda a conexão ativa com o computador do Administrador na LAN
    private var clientWriter: PrintWriter? = null // Guarda o canal de escrita para enviar respostas JSON ao computador
    private var isRunning: Boolean = false // Flag que controla se o servidor local está em execução
    private val executor = Executors.newSingleThreadExecutor() // Cria uma thread dedicada para rede (evitando NetworkOnMainThreadException)

    fun startServer() { // Método que inicia a escuta na rede Wi-Fi local (Modo A Offline)
        if (isRunning) return // Se o servidor já estiver rodando, evita abrir a porta novamente
        isRunning = true // Marca o servidor como ativo

        executor.execute { // Executa o laço de aceitação de conexões em segundo plano
            try { // Protege contra erros de porta ocupada ou desligamento do Wi-Fi
                serverSocket = ServerSocket(port) // Abre a porta TCP local (8765) na interface Wi-Fi do smartphone
                while (isRunning) { // Permanece aguardando conexões do computador do Administrador enquanto ativo
                    val socket = serverSocket?.accept() ?: break // Aceita a conexão local vinda do computador na mesma rede Wi-Fi
                    activeClientSocket = socket // Armazena a referência do socket conectado
                    atenderConexaoComputadorLocal(socket) // Processa as mensagens de controle dessa conexão
                } // Fecha o laço while
            } catch (e: Exception) { // Caso ocorra falha de rede na interface Wi-Fi
                if (isRunning) { // Se o erro não foi causado pelo fechamento normal do app
                    listener.onSessionEndedRemotely("local_server_error") // Garante o desligamento da câmera por segurança
                } // Fecha o if
            } // Fecha o bloco try/catch
        } // Fecha a tarefa do executor
    } // Fecha o método startServer

    private fun atenderConexaoComputadorLocal(socket: Socket) { // Lê e interpreta os comandos enviados pelo computador na LAN
        try { // Inicia leitura do fluxo de dados do socket local
            val reader = BufferedReader(InputStreamReader(socket.getInputStream())) // Cria leitor de linhas UTF-8 vindas do computador
            clientWriter = PrintWriter(socket.getOutputStream(), true) // Cria escritor com auto-flush para responder ao computador

            var line: String? // Variável que recebe cada linha JSON enviada pelo painel Nexter
            while (reader.readLine().also { line = it } != null) { // Lê continuamente enquanto a conexão Wi-Fi estiver aberta
                val payload = line ?: continue // Se a linha for nula, avança para a próxima leitura
                if (!payload.trim().startsWith("{")) continue // Ignora linhas de cabeçalho HTTP que não sejam objetos JSON

                val json = JSONObject(payload) // Converte a string recebida em um objeto JSON estruturado
                when (json.optString("type")) { // Verifica o tipo de comando recebido na rede local
                    "NEXMON_SESSION_REQUEST" -> { // Comando 1: Solicitação de abertura de sessão de câmera
                        val sessionId = json.optString("sessionId", "SESS-LOCAL") // Extrai o ID da sessão
                        val adminName = json.optString("administratorName", "Administrador") // Extrai o nome do Administrador responsável
                        val cameraFacing = json.optString("cameraFacing", "rear") // Extrai a câmera desejada ("front" ou "rear")
                        val maxDuration = json.optInt("maxDurationSeconds", 900) // Extrai a validade da autorização (padrão 15 min)
                        listener.onSessionRequested(sessionId, adminName, cameraFacing, maxDuration) // Aciona o diálogo de autorização na tela do celular
                    } // Fecha o caso NEXMON_SESSION_REQUEST
                    "NEXMON_SWITCH_CAMERA" -> { // Comando 2: Troca entre câmera frontal e câmera traseira
                        val novaCamera = json.optString("cameraFacing", "rear") // Extrai a nova lente desejada
                        listener.onSwitchCameraRequested(novaCamera) // Solicita a troca de lente na MainActivity
                    } // Fecha o caso NEXMON_SWITCH_CAMERA
                    "NEXMON_END_SESSION" -> { // Comando 3: Encerramento remoto da sessão pelo Administrador
                        listener.onSessionEndedRemotely("ended_by_admin") // Desliga a câmera imediatamente
                    } // Fecha o caso NEXMON_END_SESSION
                } // Fecha o bloco when
            } // Fecha o laço while de leitura
        } catch (e: Exception) { // Se a conexão Wi-Fi cair ou o cabo/roteador perder comunicação
            listener.onSessionEndedRemotely("connection_lost_local_wifi") // Encerra a sessão imediatamente conforme política da Seção 2.3 Modo A
        } finally { // Bloco executado sempre ao final da conexão
            try { socket.close() } catch (_: Exception) {} // Garante que o socket local seja fechado para liberar recursos
        } // Fecha o bloco try/catch/finally
    } // Fecha o método atenderConexaoComputadorLocal

    fun enviarConsentimentoAprovado(sessionId: String, cameraFacing: String) { // Envia ao computador a confirmação de que o usuário aprovou a sessão
        val msg = JSONObject().apply { // Constrói o pacote JSON de resposta positiva
            put("type", "USER_CONSENT_GRANTED_OFFER") // Define o tipo da mensagem indicando consentimento concedido
            put("sessionId", sessionId) // Inclui o identificador da sessão autorizada
            put("cameraFacing", cameraFacing) // Confirma qual câmera ("front" ou "rear") foi iniciada
            put("authorizedByDeviceOwner", true) // Registra explicitamente que o proprietário do aparelho autorizou
        } // Fecha a montagem do JSONObject
        clientWriter?.println(msg.toString()) // Transmite o pacote JSON diretamente pela rede Wi-Fi local
    } // Fecha o método enviarConsentimentoAprovado

    fun enviarConsentimentoRecusado(sessionId: String) { // Envia ao computador o aviso de que o usuário recusou a abertura da câmera
        val msg = JSONObject().apply { // Constrói o pacote JSON de recusa
            put("type", "USER_CONSENT_REJECTED") // Define o tipo indicando recusa pelo proprietário do aparelho
            put("sessionId", sessionId) // Inclui o identificador da sessão recusada
        } // Fecha a montagem do JSONObject
        clientWriter?.println(msg.toString()) // Transmite a recusa pela rede Wi-Fi local
    } // Fecha o método enviarConsentimentoRecusado

    fun enviarInterrupcaoPeloUsuario() { // Envia ao computador o aviso de que o usuário apertou o botão "PARAR TRANSMISSÃO"
        val msg = JSONObject().apply { // Constrói o pacote JSON de interrupção imediata
            put("type", "USER_STOPPED_STREAM") // Define o tipo indicando interrupção pelo usuário do smartphone
        } // Fecha a montagem do JSONObject
        clientWriter?.println(msg.toString()) // Transmite o aviso imediato pela rede Wi-Fi local
    } // Fecha o método enviarInterrupcaoPeloUsuario

    fun obterIpWifiLocal(context: Context): String { // Descobre o endereço IPv4 local do smartphone na rede Wi-Fi corporativa
        try { // Inicia varredura segura das placas de rede do aparelho Android
            val interfaces = NetworkInterface.getNetworkInterfaces() // Obtém todas as interfaces de rede do dispositivo (wlan0, etc.)
            while (interfaces.hasMoreElements()) { // Percorre cada interface de rede encontrada
                val networkInterface = interfaces.nextElement() // Obtém a interface atual
                val addresses = networkInterface.inetAddresses // Obtém a lista de endereços IP vinculados a essa interface
                while (addresses.hasMoreElements()) { // Percorre cada endereço IP da interface
                    val addr = addresses.nextElement() // Obtém o endereço atual
                    if (!addr.isLoopbackAddress && addr is Inet4Address) { // Filtra apenas endereços IPv4 reais da rede local (ignorando 127.0.0.1)
                        return addr.hostAddress ?: "127.0.0.1" // Retorna o endereço IP da rede Wi-Fi (ex: 192.168.1.105)
                    } // Fecha o if de validação IPv4
                } // Fecha o laço interno de endereços
            } // Fecha o laço externo de interfaces
        } catch (_: Exception) {} // Ignora exceções caso o Wi-Fi esteja temporariamente desligado
        return "127.0.0.1" // Retorna loopback caso o aparelho não esteja conectado a uma rede Wi-Fi
    } // Fecha o método obterIpWifiLocal

    fun stopServer() { // Encerra o servidor local Wi-Fi quando o aplicativo é fechado
        isRunning = false // Sinaliza para interromper o laço de escuta
        try { activeClientSocket?.close() } catch (_: Exception) {} // Fecha o socket do cliente conectado, se houver
        try { serverSocket?.close() } catch (_: Exception) {} // Fecha a porta local 8765 com segurança
    } // Fecha o método stopServer
} // Fecha a classe LocalWifiSignalingServer
