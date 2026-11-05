package com.nexter.nexmonmobile // Define o pacote Kotlin do aplicativo Android NEXMON Mobile

import android.Manifest // Importa as constantes de permissões nativas do sistema operacional Android
import android.content.Intent // Importa a classe Intent para iniciar e parar o serviço de câmera em primeiro plano
import android.content.pm.PackageManager // Importa o gerenciador de pacotes para verificar se a permissão de câmera foi concedida
import android.os.Bundle // Importa a classe Bundle usada no ciclo de vida onCreate da Activity
import android.view.View // Importa a classe View para controlar a visibilidade de botões na tela
import android.widget.Button // Importa o componente visual de botão (Button) do Android
import android.widget.TextView // Importa o componente visual de texto (TextView) do Android
import androidx.appcompat.app.AlertDialog // Importa a caixa de diálogo modal para solicitar autorização explícita ao usuário
import androidx.appcompat.app.AppCompatActivity // Importa a classe base de Activity compatível com versões modernas do Android
import androidx.camera.core.CameraSelector // Importa o seletor de lente do CameraX (Frontal ou Traseira)
import androidx.camera.core.Preview // Importa o caso de uso de pré-visualização em tempo real do Android CameraX
import androidx.camera.lifecycle.ProcessCameraProvider // Importa o provedor que vincula a câmera ao ciclo de vida da tela
import androidx.camera.view.PreviewView // Importa o componente visual que exibe a imagem da câmera na tela do celular
import androidx.core.app.ActivityCompat // Importa o utilitário para solicitar permissões em tempo de execução ao proprietário
import androidx.core.content.ContextCompat // Importa o utilitário para verificar permissões e iniciar ForegroundServices

// ============================================================================
// ARQUIVO: MainActivity.kt — TELA PRINCIPAL E CONSENTIMENTO DO USUÁRIO
// OBJETIVO: Solicitar permissão explícita a cada sessão, exibir pré-visualização
//           ao vivo (CameraX), indicar claramente quando a câmera está ativa e
//           disponibilizar botão para interromper a transmissão imediatamente.
// ============================================================================
class MainActivity : AppCompatActivity(), LocalWifiSignalingServer.SignalingListener { // Declara a tela principal implementando o ouvinte de sinalização local

    private lateinit var previewView: PreviewView // Componente visual que mostra na tela do smartphone o que a câmera está capturando
    private lateinit var txtStatusBanner: TextView // Faixa de texto no topo que informa claramente quando a câmera está ligada ou desligada
    private lateinit var txtLocalIpInfo: TextView // Rótulo que exibe o endereço IP:Porta do celular na rede Wi-Fi local (Modo A)
    private lateinit var btnStopImmediately: Button // Botão vermelho sempre visível durante a sessão para o usuário parar a transmissão na hora
    private lateinit var btnSwitchCameraLocal: Button // Botão que permite alternar entre a câmera frontal e a câmera traseira

    private var localSignalingServer: LocalWifiSignalingServer? = null // Referência ao servidor local de sinalização Wi-Fi (Modo A Offline)
    private var currentCameraFacing: String = "rear" // Guarda qual câmera está selecionada no momento ("rear" = traseira, "front" = frontal)
    private var isStreamingActive: Boolean = false // Indica se existe uma sessão de transmissão autorizada em andamento

    companion object { // Inicia bloco de constantes estáticas da classe MainActivity
        private const val REQUEST_CODE_PERMISSIONS = 1001 // Código numérico identificador do pedido de permissão ao Android
        private val REQUIRED_PERMISSIONS = arrayOf(Manifest.permission.CAMERA) // Lista de permissões do sistema exigidas para usar a câmera
    } // Fecha o bloco companion object

    override fun onCreate(savedInstanceState: Bundle?) { // Método executado pelo Android quando o aplicativo é aberto pelo usuário
        super.onCreate(savedInstanceState) // Chama a implementação da classe pai AppCompatActivity

        previewView = PreviewView(this) // Instancia o visor de pré-visualização do Android CameraX
        txtStatusBanner = TextView(this) // Instancia o texto de status de atividade da câmera
        txtLocalIpInfo = TextView(this) // Instancia o texto que mostra o IP na rede Wi-Fi local
        btnStopImmediately = Button(this) // Instancia o botão de interrupção imediata da transmissão
        btnSwitchCameraLocal = Button(this) // Instancia o botão de alternância de lente (frontal/traseira)

        btnStopImmediately.text = "PARAR TRANSMISSÃO IMEDIATAMENTE" // Define o rótulo claro do botão de parada imediata (Seção 2.2 e 3.4)
        btnStopImmediately.visibility = View.GONE // Mantém o botão oculto enquanto a câmera estiver desligada
        btnStopImmediately.setOnClickListener { // Define a ação executada assim que o proprietário toca no botão de parar
            interromperTransmissaoPeloUsuario() // Desliga a câmera imediatamente e encerra a sessão
        } // Fecha o listener do botão de parada

        btnSwitchCameraLocal.text = "Alternar Câmera (Frontal / Traseira)" // Define o rótulo do botão de troca de câmera
        btnSwitchCameraLocal.setOnClickListener { // Define a ação executada ao tocar em alternar câmera
            val novaLente = if (currentCameraFacing == "rear") "front" else "rear" // Inverte entre câmera traseira ("rear") e frontal ("front")
            alternarLenteCameraX(novaLente) // Aplica imediatamente a nova lente no CameraX
        } // Fecha o listener do botão de alternar câmera

        if (!possuiPermissoesNecessarias()) { // Verifica se o proprietário já concedeu a permissão de câmera do Android
            ActivityCompat.requestPermissions(this, REQUIRED_PERMISSIONS, REQUEST_CODE_PERMISSIONS) // Solicita a permissão oficial do sistema operacional Android
        } else { // Caso a permissão do sistema já tenha sido concedida anteriormente
            iniciarEscutaRedeLocalModoA() // Inicia o servidor local Wi-Fi (Modo A) aguardando solicitações de sessão
        } // Fecha o bloco condicional de permissões
    } // Fecha o método onCreate

    private fun possuiPermissoesNecessarias(): Boolean { // Função que checa se todas as permissões em REQUIRED_PERMISSIONS foram aprovadas
        return REQUIRED_PERMISSIONS.all { // Percorre cada permissão necessária
            ContextCompat.checkSelfPermission(baseContext, it) == PackageManager.PERMISSION_GRANTED // Verifica se o status é PERMISSION_GRANTED
        } // Fecha o bloco all
    } // Fecha a função possuiPermissoesNecessarias

    private fun iniciarEscutaRedeLocalModoA() { // Inicia o servidor WebSocket/TCP local para comunicação direta na rede Wi-Fi (Modo A)
        localSignalingServer = LocalWifiSignalingServer(port = 8765, listener = this) // Cria o servidor local na porta 8765 passando esta Activity como ouvinte
        localSignalingServer?.startServer() // Inicia a thread de escuta na rede Wi-Fi local
        val ipLocal = localSignalingServer?.obterIpWifiLocal(this) ?: "0.0.0.0" // Obtém o IP do smartphone no roteador Wi-Fi local
        txtLocalIpInfo.text = "Modo A (Wi-Fi Local Ativo): ws://$ipLocal:8765" // Mostra o endereço local na tela para vinculação com o Nexter
        txtStatusBanner.text = "CÂMERA DESATIVADA — Aguardando solicitação autorizada" // Informa claramente que a câmera está desligada
    } // Fecha a função iniciarEscutaRedeLocalModoA

    override fun onSessionRequested( // Callback acionado quando o Administrador solicita início de sessão pelo painel Nexter Web
        sessionId: String, // Identificador único da sessão solicitada
        administratorName: String, // Nome ou e-mail do Administrador responsável pela solicitação
        cameraFacing: String, // Tipo de câmera solicitada ("front" para frontal ou "rear" para traseira)
        maxDurationSeconds: Int // Tempo máximo de validade da autorização em segundos
    ) { // Abre o método onSessionRequested
        runOnUiThread { // Garante que o diálogo seja exibido na Thread Principal de interface gráfica (UI Thread)
            val nomeCamera = if (cameraFacing == "front") "Câmera Frontal" else "Câmera Traseira" // Traduz o identificador da câmera para português claro
            val minutosValidade = maxDurationSeconds / 60 // Converte o tempo de expiração de segundos para minutos

            AlertDialog.Builder(this) // Constrói a caixa de diálogo modal obrigatória de consentimento (Seção 3.1 da O.D.)
                .setTitle("Solicitação de Câmera — NEXMON Mobile") // Define o título visível do alerta de solicitação
                .setMessage( // Define a mensagem transparente detalhando quem pediu e como funcionará a sessão
                    "O Administrador '$administratorName' está solicitando acesso à $nomeCamera deste smartphone.\n\n" + // Informa o administrador e a lente
                    "• Sessão: $sessionId\n" + // Informa o código de auditoria da sessão
                    "• Validade máxima da autorização: $minutosValidade minutos\n" + // Informa quando a autorização expirará automaticamente
                    "• A pré-visualização e o botão de parada imediata ficarão visíveis na tela.\n\n" + // Garante transparência visual ao usuário
                    "Você autoriza o início desta transmissão agora?" // Pergunta explícita de consentimento
                ) // Fecha a montagem da mensagem
                .setCancelable(false) // Impede fechamento acidental fora da caixa para exigir resposta explícita (Autorizar ou Recusar)
                .setPositiveButton("AUTORIZAR NESTA SESSÃO") { _, _ -> // Botão de aprovação explícita pelo proprietário do aparelho
                    aprovarEIniciarSessaoCamera(sessionId, cameraFacing, maxDurationSeconds) // Inicia a câmera somente após o clique de autorização
                } // Fecha configuração do botão positivo
                .setNegativeButton("RECUSAR") { _, _ -> // Botão para o proprietário negar a abertura da câmera
                    recusarSolicitacaoSessao(sessionId) // Mantém a câmera desligada e avisa o painel administrativo
                } // Fecha configuração do botão negativo
                .show() // Exibe o diálogo imediatamente na tela do smartphone
        } // Fecha o bloco runOnUiThread
    } // Fecha o método onSessionRequested

    private fun aprovarEIniciarSessaoCamera( // Método executado exclusivamente após o usuário aprovar a sessão no diálogo
        sessionId: String, // ID da sessão aprovada
        cameraFacing: String, // Lente aprovada ("front" ou "rear")
        maxDurationSeconds: Int // Tempo de validade da autorização desta sessão
    ) { // Abre o método aprovarEIniciarSessaoCamera
        currentCameraFacing = cameraFacing // Salva qual lente está ativa na sessão atual
        isStreamingActive = true // Marca o estado interno como transmissão ativa

        txtStatusBanner.text = "● TRANSMISSÃO AO VIVO ATIVA ($currentCameraFacing) — Sessão $sessionId" // Exibe indicador visível de câmera ativa na tela (Seção 3.2)
        btnStopImmediately.visibility = View.VISIBLE // Torna visível o botão vermelho para interromper a transmissão a qualquer instante

        val serviceIntent = Intent(this, CameraSessionService::class.java).apply { // Cria a intenção para iniciar o Serviço em Primeiro Plano (ForegroundService)
            action = CameraSessionService.ACTION_START_SESSION // Define a ação de início de sessão autorizada
            putExtra(CameraSessionService.EXTRA_SESSION_ID, sessionId) // Passa o ID da sessão para a notificação do Android
            putExtra(CameraSessionService.EXTRA_CAMERA_FACING, cameraFacing) // Passa o tipo de câmera para a notificação
            putExtra(CameraSessionService.EXTRA_MAX_DURATION_SEC, maxDurationSeconds) // Passa o tempo limite para expiração automática
        } // Fecha configuração do Intent
        ContextCompat.startForegroundService(this, serviceIntent) // Inicia o ForegroundService (ativando o ícone verde de privacidade do Android)

        iniciarCameraXComPreviewVisivel(cameraFacing) // Liga o sensor da câmera via CameraX mostrando a pré-visualização na tela do celular

        localSignalingServer?.enviarConsentimentoAprovado(sessionId, cameraFacing) // Envia ao computador a confirmação de autorização e inicia o fluxo WebRTC
    } // Fecha o método aprovarEIniciarSessaoCamera

    private fun iniciarCameraXComPreviewVisivel(cameraFacing: String) { // Vincula o Android CameraX ao PreviewView visível na tela do aparelho
        val cameraProviderFuture = ProcessCameraProvider.getInstance(this) // Solicita a instância do gerenciador de câmeras CameraX do Android
        cameraProviderFuture.addListener({ // Registra o código que executará assim que o CameraX estiver pronto
            val cameraProvider = cameraProviderFuture.get() // Obtém o provedor de câmera inicializado

            val preview = Preview.Builder().build().also { // Constrói o fluxo de pré-visualização de vídeo (Preview)
                it.setSurfaceProvider(previewView.surfaceProvider) // Conecta o fluxo de vídeo diretamente ao componente visível na tela do usuário
            } // Fecha a configuração do Preview

            val cameraSelector = if (cameraFacing == "front") { // Verifica se a câmera solicitada é a frontal
                CameraSelector.DEFAULT_FRONT_CAMERA // Seleciona a câmera frontal oficial do dispositivo Android
            } else { // Caso contrário, utiliza a câmera traseira
                CameraSelector.DEFAULT_BACK_CAMERA // Seleciona a câmera traseira principal do dispositivo Android
            } // Fecha a seleção da câmera

            try { // Inicia bloco seguro para abertura da câmera física
                cameraProvider.unbindAll() // Fecha qualquer sessão de câmera anterior antes de abrir a lente escolhida
                cameraProvider.bindToLifecycle(this, cameraSelector, preview) // Vincula a câmera selecionada ao ciclo de vida desta Activity
            } catch (e: Exception) { // Captura falhas caso o hardware da câmera esteja ocupado por outro app
                txtStatusBanner.text = "Erro ao abrir CameraX: ${e.message}" // Informa o erro de forma visível na tela
            } // Fecha o bloco try/catch
        }, ContextCompat.getMainExecutor(this)) // Executa o listener na thread principal do Android
    } // Fecha o método iniciarCameraXComPreviewVisivel

    override fun onSwitchCameraRequested(cameraFacing: String) { // Callback acionado quando o Administrador pede troca entre câmera frontal e traseira
        runOnUiThread { // Executa na thread de interface gráfica do Android
            alternarLenteCameraX(cameraFacing) // Realiza a troca da lente mantendo a pré-visualização visível
        } // Fecha o runOnUiThread
    } // Fecha o método onSwitchCameraRequested

    private fun alternarLenteCameraX(cameraFacing: String) { // Alterna entre câmera frontal e traseira apenas se a sessão já estiver autorizada
        if (!isStreamingActive) return // Se não houver sessão autorizada ativa, ignora qualquer comando de troca de câmera
        currentCameraFacing = cameraFacing // Atualiza o estado da lente atual ("front" ou "rear")
        txtStatusBanner.text = "● TRANSMISSÃO AO VIVO ATIVA ($currentCameraFacing)" // Atualiza o indicador visível na tela do celular
        iniciarCameraXComPreviewVisivel(cameraFacing) // Reabre o CameraX com a nova lente escolhida
    } // Fecha o método alternarLenteCameraX

    private fun recusarSolicitacaoSessao(sessionId: String) { // Executado quando o proprietário toca em "RECUSAR" no diálogo de autorização
        isStreamingActive = false // Garante que o estado de transmissão permanece falso
        txtStatusBanner.text = "Solicitação recusada pelo usuário. Câmera permanece desligada." // Informa na tela que a câmera não foi aberta
        localSignalingServer?.enviarConsentimentoRecusado(sessionId) // Notifica o painel Nexter que o usuário recusou a solicitação
    } // Fecha o método recusarSolicitacaoSessao

    private fun interromperTransmissaoPeloUsuario() { // Executado imediatamente quando o usuário toca em "PARAR TRANSMISSÃO IMEDIATAMENTE"
        desligarCameraELimparSessao() // Corta a captura do CameraX e encerra o serviço de primeiro plano
        localSignalingServer?.enviarInterrupcaoPeloUsuario() // Notifica o computador do Administrador que o usuário interrompeu a sessão
        txtStatusBanner.text = "Transmissão interrompida imediatamente pelo usuário do aparelho." // Atualiza o status visível na tela
    } // Fecha o método interromperTransmissaoPeloUsuario

    override fun onSessionEndedRemotely(reason: String) { // Callback acionado quando o Administrador encerra a sessão ou quando o Wi-Fi cai
        runOnUiThread { // Executa na thread principal do Android
            desligarCameraELimparSessao() // Desliga o sensor da câmera imediatamente (Seção 2.3 Modo A)
            txtStatusBanner.text = "Sessão encerrada ($reason). Câmera desligada." // Exibe o motivo do encerramento na tela do celular
        } // Fecha o runOnUiThread
    } // Fecha o método onSessionEndedRemotely

    private fun desligarCameraELimparSessao() { // Libera o hardware da câmera e remove a notificação de transmissão ativa
        isStreamingActive = false // Marca a sessão como inativa
        btnStopImmediately.visibility = View.GONE // Oculta o botão de parada pois a câmera já foi desligada

        val cameraProviderFuture = ProcessCameraProvider.getInstance(this) // Obtém referência ao provedor do CameraX
        cameraProviderFuture.addListener({ // Assim que disponível
            cameraProviderFuture.get().unbindAll() // Desvincula e desliga imediatamente o sensor físico da câmera
        }, ContextCompat.getMainExecutor(this)) // Executa na thread principal

        val stopIntent = Intent(this, CameraSessionService::class.java).apply { // Cria intenção para encerrar o ForegroundService
            action = CameraSessionService.ACTION_STOP_SESSION // Define ação de parada imediata do serviço
        } // Fecha configuração do Intent
        startService(stopIntent) // Envia comando de parada ao CameraSessionService
    } // Fecha o método desligarCameraELimparSessao

    override fun onDestroy() { // Método chamado pelo Android quando a Activity é fechada
        super.onDestroy() // Executa limpeza padrão da superclasse
        desligarCameraELimparSessao() // Garante que a câmera seja desligada ao fechar o aplicativo
        localSignalingServer?.stopServer() // Fecha a porta de rede local com segurança
    } // Fecha o método onDestroy
} // Fecha a classe MainActivity
