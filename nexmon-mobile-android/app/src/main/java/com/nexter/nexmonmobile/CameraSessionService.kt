package com.nexter.nexmonmobile // Define o pacote Kotlin do aplicativo Android NEXMON Mobile

import android.app.Notification // Importa a classe de Notificação do sistema operacional Android
import android.app.NotificationChannel // Importa a classe de Canal de Notificação exigida a partir do Android 8.0 (Oreo)
import android.app.NotificationManager // Importa o gerenciador de notificações da barra de status do Android
import android.app.PendingIntent // Importa PendingIntent para permitir que o usuário pare a câmera clicando na própria notificação
import android.app.Service // Importa a classe base Service do Android
import android.content.Context // Importa o contexto do sistema operacional
import android.content.Intent // Importa a classe Intent para receber comandos da Activity ou da barra de notificações
import android.content.pm.ServiceInfo // Importa constantes de tipo de serviço em primeiro plano (FOREGROUND_SERVICE_TYPE_CAMERA)
import android.os.Build // Importa informações da versão do sistema Android em execução no aparelho
import android.os.Handler // Importa Handler para agendar o encerramento automático quando a autorização expirar
import android.os.IBinder // Importa interface IBinder obrigatória para serviços Android
import android.os.Looper // Importa o Looper da thread principal do sistema
import androidx.core.app.NotificationCompat // Importa o construtor compatível de notificações AndroidX

// ============================================================================
// ARQUIVO: CameraSessionService.kt — SERVIÇO EM PRIMEIRO PLANO E EXPIRAÇÃO
// OBJETIVO: Manter notificação persistente e indicador nativo de privacidade
//           do Android visíveis durante toda a transmissão e encerrar a sessão
//           automaticamente assim que o tempo da autorização expirar.
// ============================================================================
class CameraSessionService : Service() { // Declara o serviço de câmera em primeiro plano herdando de android.app.Service

    private val handler = Handler(Looper.getMainLooper()) // Instancia agendador vinculado à thread principal para controlar a expiração da sessão
    private var expirationRunnable: Runnable? = null // Guarda a tarefa agendada que desligará a câmera quando o tempo limite acabar

    companion object { // Inicia bloco de constantes estáticas do serviço
        const val CHANNEL_ID = "nexmon_mobile_camera_channel" // Identificador único do canal de notificação visível no Android
        const val NOTIFICATION_ID = 4001 // Identificador numérico da notificação fixa na barra de status

        const val ACTION_START_SESSION = "com.nexter.nexmonmobile.ACTION_START_SESSION" // Ação que inicia o monitoramento da sessão autorizada
        const val ACTION_STOP_SESSION = "com.nexter.nexmonmobile.ACTION_STOP_SESSION" // Ação que interrompe imediatamente a sessão de câmera

        const val EXTRA_SESSION_ID = "extra_session_id" // Chave do parâmetro que transporta o ID da sessão
        const val EXTRA_CAMERA_FACING = "extra_camera_facing" // Chave do parâmetro que transporta a câmera escolhida ("front" ou "rear")
        const val EXTRA_MAX_DURATION_SEC = "extra_max_duration_sec" // Chave do parâmetro que define a duração máxima da autorização
    } // Fecha o bloco companion object

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int { // Método executado sempre que o serviço recebe um comando
        when (intent?.action) { // Avalia qual ação foi solicitada no Intent
            ACTION_START_SESSION -> { // Caso seja o início de uma sessão autorizada pelo usuário
                val sessionId = intent.getStringExtra(EXTRA_SESSION_ID) ?: "SESS" // Lê o identificador da sessão
                val cameraFacing = intent.getStringExtra(EXTRA_CAMERA_FACING) ?: "rear" // Lê qual câmera foi autorizada
                val maxDurationSec = intent.getIntExtra(EXTRA_MAX_DURATION_SEC, 900) // Lê o tempo limite da autorização (padrão: 900s = 15 min)

                iniciarNotificacaoVisivelCameraAtiva(sessionId, cameraFacing) // Exibe a notificação obrigatória e ativa o indicador do Android
                agendarExpiracaoAutomaticaDaAutorizacao(maxDurationSec) // Inicia o cronômetro de encerramento automático da autorização
            } // Fecha o bloco ACTION_START_SESSION
            ACTION_STOP_SESSION -> { // Caso o usuário ou o sistema solicite o encerramento imediato da sessão
                encerrarServicoImediatamente() // Remove a notificação e para o serviço na hora
            } // Fecha o bloco ACTION_STOP_SESSION
        } // Fecha o bloco when
        return START_NOT_STICKY // Informa ao Android para NÃO reiniciar o serviço sozinho após encerrado (impede reativação sem consentimento)
    } // Fecha o método onStartCommand

    private fun iniciarNotificacaoVisivelCameraAtiva(sessionId: String, cameraFacing: String) { // Cria e exibe a notificação persistente de câmera em uso
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager // Obtém o gerenciador de notificações do Android

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) { // Verifica se o Android é versão 8.0 (API 26) ou superior
            val channel = NotificationChannel( // Cria o canal de notificação de alta prioridade (visível ao usuário)
                CHANNEL_ID, // ID do canal
                "NEXMON Mobile — Indicador de Câmera Ativa", // Nome do canal exibido nas configurações do Android
                NotificationManager.IMPORTANCE_HIGH // Importância alta para garantir que o usuário veja que a câmera está ligada
            ).apply { // Configura propriedades adicionais do canal
                description = "Exibe alerta visível sempre que uma sessão de câmera autorizada estiver em andamento." // Descrição transparente
            } // Fecha o apply do canal
            manager.createNotificationChannel(channel) // Registra o canal no sistema operacional Android
        } // Fecha o if de versão do Android

        val stopIntent = Intent(this, CameraSessionService::class.java).apply { // Cria o Intent acionado pelo botão "PARAR TRANSMISSÃO AGORA" da notificação
            action = ACTION_STOP_SESSION // Define a ação de parada imediata
        } // Fecha o apply do stopIntent
        val stopPendingIntent = PendingIntent.getService( // Empacota o Intent em um PendingIntent executável a partir da barra de status
            this, // Contexto atual
            0, // Código de requisição
            stopIntent, // Intent de parada
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE // Flags de segurança exigidas pelo Android 12+
        ) // Fecha a criação do PendingIntent

        val lenteDescricao = if (cameraFacing == "front") "Câmera Frontal" else "Câmera Traseira" // Define o nome legível da lente em uso

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID) // Constrói a notificação persistente (Seção 3.2 e 3.5 da O.D.)
            .setContentTitle("Câmera Ativa — NEXMON Mobile") // Título claro informando que a câmera está em funcionamento
            .setContentText("Transmitindo $lenteDescricao (Sessão $sessionId). Toque abaixo para interromper.") // Texto explicativo
            .setSmallIcon(android.R.drawable.presence_video_online) // Ícone nativo de câmera de vídeo ativa na barra superior
            .setOngoing(true) // Mantém a notificação fixa enquanto a câmera estiver ligada
            .setPriority(NotificationCompat.PRIORITY_HIGH) // Define prioridade alta de visibilidade
            .addAction( // Adiciona botão de interrupção imediata diretamente na notificação
                android.R.drawable.ic_media_pause, // Ícone de pausa/parada
                "PARAR TRANSMISSÃO AGORA", // Rótulo do botão de parada imediata pelo usuário
                stopPendingIntent // Ação executada ao tocar no botão
            ) // Fecha adição da ação
            .build() // Finaliza o objeto Notification

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) { // Em Android 10 (API 29) a Android 14+ (API 34+)
            startForeground( // Inicia o serviço em primeiro plano declarando explicitamente o uso de câmera ao sistema operacional
                NOTIFICATION_ID, // ID da notificação
                notification, // Objeto de notificação visível
                ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA // Ativa o indicador verde oficial de privacidade do Android no topo da tela
            ) // Fecha startForeground tipado
        } else { // Em versões anteriores ao Android 10
            startForeground(NOTIFICATION_ID, notification) // Inicia o serviço em primeiro plano com a notificação visível
        } // Fecha condicional de versão
    } // Fecha o método iniciarNotificacaoVisivelCameraAtiva

    private fun agendarExpiracaoAutomaticaDaAutorizacao(maxDurationSec: Int) { // Agenda o término automático quando a autorização expirar (Seção 2.2)
        expirationRunnable?.let { handler.removeCallbacks(it) } // Cancela qualquer agendamento anterior caso exista

        expirationRunnable = Runnable { // Cria a rotina que será disparada ao atingir o tempo limite da sessão
            encerrarServicoImediatamente() // Encerra a sessão automaticamente por expiração da autorização
        } // Fecha criação do Runnable
        handler.postDelayed(expirationRunnable!!, maxDurationSec * 1000L) // Agenda a execução para daqui a maxDurationSec segundos
    } // Fecha o método agendarExpiracaoAutomaticaDaAutorizacao

    private fun encerrarServicoImediatamente() { // Cancela o temporizador, remove a notificação e encerra o serviço
        expirationRunnable?.let { handler.removeCallbacks(it) } // Remove o callback pendente do Handler
        expirationRunnable = null // Limpa a referência do Runnable
        stopForeground(STOP_FOREGROUND_REMOVE) // Remove imediatamente a notificação de primeiro plano da barra de status
        stopSelf() // Encerra a instância do CameraSessionService no Android
    } // Fecha o método encerrarServicoImediatamente

    override fun onBind(intent: Intent?): IBinder? = null // Serviço iniciado via startForegroundService não utiliza vínculo (bind) direto
} // Fecha a classe CameraSessionService
