/**
 * ============================================================================
 * MÓDULO: NEXMON MOBILE — CONTROLE REMOTO DE CÂMERA (v1.0)
 * Arquivo: js/nexmon-mobile.js
 * Projeto: NEXTER / NEXMON Mobile
 * ============================================================================
 *
 * OBJETIVO DESTE ARQUIVO NO SISTEMA:
 * Controlar toda a lógica de interface administrativa no Nexter Web para:
 * 1. Gerenciar o cadastro e vinculação segura de smartphones Android.
 * 2. Operar em dois modos de conectividade:
 *    - MODO A (Prioridade 1 - Rede Wi-Fi Local Offline): Conecta o computador
 *      diretamente ao smartphone na mesma sub-rede Wi-Fi via WebSocket local
 *      e transmite o vídeo por WebRTC LAN sem depender do Firebase nem de internet.
 *    - MODO B (Prioridade 2 - Remoto via Internet): Utiliza o Firebase Firestore
 *      exclusivamente para autenticação, registro e sinalização (SDP/ICE),
 *      transmitindo o vídeo ponto a ponto via WebRTC, sem armazenar vídeos.
 * 3. Garantir o cumprimento estrito da Seção 3 da O.D. (Autorização e Privacidade):
 *    - Nenhuma câmera inicia sem consentimento explícito por sessão do proprietário.
 *    - O usuário do celular pode recusar ou interromper a transmissão a qualquer momento.
 *    - Toda sessão possui tempo de expiração automática da autorização.
 * 4. Registrar histórico completo e imutável de acessos para auditoria.
 * ============================================================================
 */

(function () {
    'use strict';

    // ========================================================================
    // 1. CONSTANTES E CONFIGURAÇÕES TÉCNICAS DO MÓDULO
    // ========================================================================

    // Nomes das coleções isoladas no Cloud Firestore para o NEXMON Mobile
    const COL_MOBILE_DEVICES = 'nexmon_mobile_devices';
    const COL_MOBILE_SESSIONS = 'nexmon_mobile_sessions';
    const COL_NEXMON_AUDIT = 'nexmon_audit';

    // Tempo máximo padrão de validade de uma autorização de sessão (15 minutos = 900 segundos)
    // Conforme Seção 2.2 da O.D.: "Encerramento automático da sessão quando a autorização expirar."
    const SESSION_MAX_DURATION_SECONDS = 900;

    // Configuração de servidores ICE/STUN para WebRTC:
    // - No Modo A (Wi-Fi Local Offline), iceServers fica vazio ([]) para forçar candidatos
    //   de rede local (host candidates) diretamente pelo roteador Wi-Fi, sem internet.
    // - No Modo B (Internet), utiliza servidores STUN públicos padrão para travessia NAT.
    const RTC_CONFIG_LOCAL_WIFI = { iceServers: [] };
    const RTC_CONFIG_INTERNET = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
        ]
    };

    // ========================================================================
    // 2. ESTADO INTERNO DO MÓDULO (STATE MANAGEMENT)
    // Armazena em memória os dispositivos carregados, o histórico de sessões,
    // a conexão WebRTC ativa, o WebSocket local (Modo A) e os timers.
    // ========================================================================
    const state = {
        devices: [],                        // Lista de smartphones cadastrados no Firestore
        sessions: [],                       // Lista de sessões históricas carregadas
        selectedDeviceId: '',               // ID do smartphone atualmente selecionado no painel
        connectionMode: 'local_wifi',       // 'local_wifi' (Modo A) ou 'remote_internet' (Modo B)
        cameraFacing: 'rear',               // 'rear' (Traseira) ou 'front' (Frontal)
        activeSession: null,                // Objeto com os dados da sessão em andamento
        peerConnection: null,               // Instância RTCPeerConnection do WebRTC
        localWebSocket: null,               // Instância WebSocket para sinalização local (Modo A)
        unsubDevices: null,                 // Função para cancelar listener Firestore de aparelhos
        unsubSessions: null,                // Função para cancelar listener Firestore de histórico
        unsubActiveSessionSignal: null,     // Função para cancelar listener da sessão ativa
        sessionTimerInterval: null,         // Timer de contagem regressiva de expiração da sessão
        statsInterval: null,                // Timer que coleta métricas de qualidade (bitrate/resolução)
        simulatedStreamCleanup: null        // Função para encerrar o gerador de vídeo de homologação
    };

    // ========================================================================
    // 3. FUNÇÕES AUXILIARES DE SEGURANÇA, CRIPTOGRAFIA E FORMATAÇÃO
    // ========================================================================

    /**
     * Calcula o hash SHA-256 de uma string usando a Web Crypto API nativa do navegador.
     * Serve para salvar apenas o hash do Código de Pareamento no banco de dados,
     * evitando que o código em texto puro fique exposto no Firestore.
     * @param {string} texto Texto de entrada
     * @returns {Promise<string>} Hash hexadecimal de 64 caracteres
     */
    async function gerarHashSha256(texto) {
        const encoder = new TextEncoder();
        const data = encoder.encode(texto);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * Gera um Código de Pareamento aleatório legível (ex: "NXM-4829-7310")
     * para vincular um novo smartphone Android ao painel Nexter.
     * @returns {string} Código de pareamento formatado
     */
    function gerarCodigoPareamentoAleatorio() {
        const bloco1 = Math.floor(1000 + Math.random() * 9000);
        const bloco2 = Math.floor(1000 + Math.random() * 9000);
        return `NXM-${bloco1}-${bloco2}`;
    }

    /**
     * Formata um Timestamp do Firebase ou objeto Date para o padrão brasileiro (dd/mm/aaaa hh:mm:ss).
     * @param {any} valor Timestamp do Firestore, Date ou string ISO
     * @returns {string} Data e hora formatadas
     */
    function formatarDataHora(valor) {
        if (!valor) return '—';
        try {
            const d = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
            if (isNaN(d.getTime())) return '—';
            return d.toLocaleString('pt-BR');
        } catch (err) {
            return '—';
        }
    }

    /**
     * Escapa caracteres especiais HTML para prevenir vulnerabilidades XSS
     * ao renderizar textos vindos do banco de dados ou da rede local.
     * @param {string} str Texto bruto
     * @returns {string} Texto seguro para inserção no DOM
     */
    function escaparHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    /**
     * Registra um evento na coleção de auditoria administrativa ('nexmon_audit').
     * Garante rastreabilidade de quem cadastrou aparelhos, solicitou câmeras ou encerrou sessões.
     * @param {string} action Nome da ação executada
     * @param {string} deviceId ID do smartphone relacionado
     * @param {object} metadata Detalhes adicionais da operação
     */
    async function registrarAuditoriaMobile(action, deviceId, metadata = {}) {
        try {
            const user = firebase.auth().currentUser;
            if (!user || !window.db) return;

            await window.db.collection(COL_NEXMON_AUDIT).add({
                administratorUid: user.uid,
                administratorEmail: user.email || '',
                action: action,
                deviceId: deviceId || 'N/A',
                timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                metadata: Object.assign({ module: 'NEXMON_MOBILE_V1' }, metadata)
            });
        } catch (err) {
            console.warn('[NEXMON Mobile] Aviso ao gravar log de auditoria:', err.message);
        }
    }

    // ========================================================================
    // 4. INICIALIZAÇÃO E VALIDAÇÃO DE ACESSO DO ADMINISTRADOR
    // ========================================================================

    /**
     * Inicializa o módulo NEXMON Mobile quando o Administrador abre a seção no menu.
     * Verifica se o usuário logado possui permissão administrativa antes de iniciar
     * os listeners do banco de dados e habilitar os controles.
     */
    async function inicializarNexmonMobile() {
        const user = firebase.auth().currentUser;
        const badgeAdmin = document.getElementById('nexmon-mob-admin-badge');

        // Valida se há usuário autenticado e se possui flag isAdmin no Nexter
        if (!user || !window.currentUserPermissions?.isAdmin) {
            if (badgeAdmin) {
                badgeAdmin.className = 'badge bg-danger px-3 py-2';
                badgeAdmin.innerHTML = '<i class="fas fa-lock me-1"></i> Acesso Negado';
            }
            if (typeof window.mostrarMensagem === 'function') {
                window.mostrarMensagem('Acesso restrito exclusivamente ao Administrador Autorizado.', 'error');
            }
            return;
        }

        // Atualiza o crachá visual com a identificação do Administrador responsável
        if (badgeAdmin) {
            const nomeAdmin = window.currentUserPermissions?.nome || user.email || user.uid;
            badgeAdmin.className = 'badge bg-primary px-3 py-2';
            badgeAdmin.innerHTML = `<i class="fas fa-user-shield me-1"></i> Admin: ${escaparHtml(nomeAdmin)}`;
        }

        // Inicia a escuta em tempo real dos smartphones e do histórico de sessões
        iniciarListenersTempoReal();
    }

    /**
     * Limpa todos os listeners, conexões WebRTC, WebSockets locais e timers
     * quando o Administrador sai da tela do NEXMON Mobile para outra seção do Nexter.
     */
    function limparNexmonMobile() {
        if (state.unsubDevices) {
            state.unsubDevices();
            state.unsubDevices = null;
        }
        if (state.unsubSessions) {
            state.unsubSessions();
            state.unsubSessions = null;
        }
        if (state.unsubActiveSessionSignal) {
            state.unsubActiveSessionSignal();
            state.unsubActiveSessionSignal = null;
        }
        encerrarRecursosDeMidiaESinalizacao();
    }

    // ========================================================================
    // 5. LISTENERS EM TEMPO REAL (FIRESTORE) E RENDERIZAÇÃO DO DASHBOARD
    // ========================================================================

    /**
     * Conecta aos documentos das coleções 'nexmon_mobile_devices' e 'nexmon_mobile_sessions'
     * em tempo real (onSnapshot), atualizando automaticamente o Dashboard, a lista de
     * smartphones e a tabela de histórico sempre que houver qualquer mudança.
     */
    function iniciarListenersTempoReal() {
        if (!window.db) return;

        // Cancela listeners anteriores caso já existam para evitar duplicidade
        if (state.unsubDevices) state.unsubDevices();
        if (state.unsubSessions) state.unsubSessions();

        // Listener 1: Smartphones Cadastrados
        state.unsubDevices = window.db.collection(COL_MOBILE_DEVICES)
            .onSnapshot(snapshot => {
                state.devices = snapshot.docs.map(doc => Object.assign({ id: doc.id }, doc.data()));
                atualizarDashboardKpis();
                renderizarSelectSmartphones();
                renderizarTabelaSmartphones();
            }, err => {
                console.error('[NEXMON Mobile] Erro ao ler smartphones:', err);
            });

        // Listener 2: Histórico de Sessões de Câmera
        state.unsubSessions = window.db.collection(COL_MOBILE_SESSIONS)
            .orderBy('requestedAt', 'desc')
            .limit(100)
            .onSnapshot(snapshot => {
                state.sessions = snapshot.docs.map(doc => Object.assign({ id: doc.id }, doc.data()));
                atualizarDashboardKpis();
                renderizarTabelaHistorico();
            }, err => {
                console.error('[NEXMON Mobile] Erro ao ler histórico de sessões:', err);
            });
    }

    /**
     * Calcula e exibe os 6 indicadores do Dashboard (Seção 4.1 da O.D.):
     * - Smartphones cadastrados
     * - Dispositivos disponíveis
     * - Dispositivos conectados à rede
     * - Sessões ativas
     * - Último contato
     * - Versão do aplicativo
     */
    function atualizarDashboardKpis() {
        const agora = Date.now();
        const total = state.devices.length;

        // Dispositivos disponíveis: não bloqueados e com status 'available' ou 'online'
        const disponiveis = state.devices.filter(d =>
            d.status !== 'blocked' &&
            d.enrollmentStatus !== 'revoked' &&
            (d.status === 'available' || d.status === 'online')
        ).length;

        // Dispositivos conectados à rede: possuem IP local configurado ou contato recente (< 5 min)
        const conectadosRede = state.devices.filter(d => {
            if (d.status === 'blocked') return false;
            const ultimoMs = d.lastSeen?.toDate ? d.lastSeen.toDate().getTime() : (d.lastSeen ? new Date(d.lastSeen).getTime() : 0);
            const recente = ultimoMs > 0 && (agora - ultimoMs) < 5 * 60 * 1000;
            return recente || Boolean(d.localIpEndpoint);
        }).length;

        // Sessões ativas no momento
        const sessoesAtivas = state.sessions.filter(s =>
            s.status === 'active_streaming' || s.status === 'awaiting_user_consent'
        ).length + (state.activeSession && state.activeSession.isLocalOnly ? 1 : 0);

        // Descobre o smartphone com o contato mais recente e sua versão do app
        let ultimoContatoData = null;
        let ultimoContatoNome = 'Nenhum aparelho';
        let versaoMaisRecente = 'v1.0.0-android';

        state.devices.forEach(d => {
            if (d.appVersion) versaoMaisRecente = d.appVersion;
            const dt = d.lastSeen?.toDate ? d.lastSeen.toDate() : (d.lastSeen ? new Date(d.lastSeen) : null);
            if (dt && !isNaN(dt.getTime())) {
                if (!ultimoContatoData || dt > ultimoContatoData) {
                    ultimoContatoData = dt;
                    ultimoContatoNome = d.deviceName || d.id;
                }
            }
        });

        // Atualiza os elementos DOM dos KPIs
        const setElText = (id, txt) => {
            const el = document.getElementById(id);
            if (el) el.textContent = txt;
        };

        setElText('nexmon-mob-kpi-total', String(total));
        setElText('nexmon-mob-kpi-available', String(disponiveis));
        setElText('nexmon-mob-kpi-network', String(conectadosRede));
        setElText('nexmon-mob-kpi-active', String(sessoesAtivas));
        setElText('nexmon-mob-kpi-last-contact', ultimoContatoData ? ultimoContatoData.toLocaleTimeString('pt-BR') : '—');
        setElText('nexmon-mob-kpi-last-device', ultimoContatoNome);
        setElText('nexmon-mob-kpi-version', versaoMaisRecente);
    }

    // ========================================================================
    // 6. GERENCIAMENTO DE SMARTPHONES CADASTRADOS (CADASTRO, VÍNCULO E TABELA)
    // ========================================================================

    /**
     * Preenche o campo <select> da aba "Controle da Câmera" com todos os smartphones
     * ativos para que o Administrador escolha qual aparelho deseja solicitar sessão.
     */
    function renderizarSelectSmartphones() {
        const selectEl = document.getElementById('nexmon-mob-select-device');
        if (!selectEl) return;

        const valorAtual = state.selectedDeviceId || selectEl.value;
        let html = '<option value="">-- Selecione um smartphone --</option>';

        state.devices.forEach(dev => {
            if (dev.status === 'blocked' || dev.enrollmentStatus === 'revoked') return;
            const platLabel = dev.platform === 'iOS' ? '[iPhone/iOS]' : '[Android]';
            const ipInfo = dev.localIpEndpoint ? ` [Wi-Fi: ${dev.localIpEndpoint}]` : '';
            const sel = dev.id === valorAtual ? 'selected' : '';
            html += `<option value="${escaparHtml(dev.id)}" ${sel}>${platLabel} ${escaparHtml(dev.deviceName)} (${escaparHtml(dev.ownerName || 'Sem resp.')})${escaparHtml(ipInfo)}</option>`;
        });

        selectEl.innerHTML = html;
    }

    /**
     * Quando o Administrador seleciona um smartphone no dropdown, preenche automaticamente
     * o endereço IP:Porta da rede local (Modo A) e exibe os detalhes do aparelho.
     * @param {string} deviceId ID do smartphone selecionado
     */
    function aoSelecionarSmartphone(deviceId) {
        state.selectedDeviceId = deviceId;
        const infoEl = document.getElementById('nexmon-mob-selected-device-info');
        const inputIpEl = document.getElementById('nexmon-mob-local-endpoint');

        const dev = state.devices.find(d => d.id === deviceId);
        if (!dev) {
            if (infoEl) infoEl.textContent = 'Selecione um aparelho vinculado para ver o IP local e status.';
            return;
        }

        if (inputIpEl && dev.localIpEndpoint) {
            inputIpEl.value = dev.localIpEndpoint;
        }

        if (infoEl) {
            infoEl.innerHTML = `Modelo: <strong>${escaparHtml(dev.deviceModel || 'Android')}</strong> | Responsável: <strong>${escaparHtml(dev.ownerName || '—')}</strong> | App: <strong>${escaparHtml(dev.appVersion || '1.0.0')}</strong>`;
        }
    }

    /**
     * Renderiza a tabela da aba "Smartphones Cadastrados" com botões para
     * selecionar o aparelho, testar conectividade Wi-Fi local, bloquear ou remover.
     */
    function renderizarTabelaSmartphones() {
        const tbody = document.getElementById('nexmon-mob-devices-tbody');
        if (!tbody) return;

        if (state.devices.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" class="text-center text-muted py-4">
                        Nenhum smartphone cadastrado. Clique em <strong>"Cadastrar Smartphone"</strong> para vincular o primeiro aparelho Android.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = state.devices.map(dev => {
            const bloqueado = dev.status === 'blocked' || dev.enrollmentStatus === 'revoked';
            const badgeStatus = bloqueado
                ? '<span class="badge bg-danger"><i class="fas fa-ban me-1"></i>Bloqueado / Revogado</span>'
                : '<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>Disponível / Autorizado</span>';

            const isIos = dev.platform === 'iOS' || String(dev.deviceModel || '').toLowerCase().includes('iphone');
            const platIcon = isIos ? '<i class="fab fa-apple text-light me-1"></i>iPhone (iOS)' : '<i class="fab fa-android text-success me-1"></i>Android';
            return `
                <tr>
                    <td>
                        <div class="fw-bold text-white">${escaparHtml(dev.deviceName)}</div>
                        <small class="text-muted font-monospace">${escaparHtml(dev.id)} • ${platIcon} • ${escaparHtml(dev.deviceModel || '')}</small>
                    </td>
                    <td>${escaparHtml(dev.ownerName || '—')}</td>
                    <td>
                        <code class="text-warning">${escaparHtml(dev.localIpEndpoint || 'Não definido')}</code>
                    </td>
                    <td>${badgeStatus}</td>
                    <td><span class="badge bg-dark border border-info text-info">${escaparHtml(dev.appVersion || '1.0.0')}</span></td>
                    <td>${formatarDataHora(dev.lastSeen || dev.createdAt)}</td>
                    <td class="text-end">
                        <div class="btn-group btn-group-sm">
                            <button class="btn btn-outline-info" title="Abrir no Controle de Câmera"
                                onclick="window.NexmonMobile.irParaControleDoAparelho('${escaparHtml(dev.id)}')">
                                <i class="fas fa-video"></i> Usar
                            </button>
                            <button class="btn btn-outline-warning" title="Alternar Bloqueio / Revogação"
                                onclick="window.NexmonMobile.alternarBloqueioSmartphone('${escaparHtml(dev.id)}')">
                                <i class="fas ${bloqueado ? 'fa-unlock' : 'fa-ban'}"></i>
                            </button>
                            <button class="btn btn-outline-danger" title="Remover Smartphone"
                                onclick="window.NexmonMobile.removerSmartphone('${escaparHtml(dev.id)}')">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    /**
     * Abre o modal Bootstrap para cadastro de um novo smartphone Android.
     */
    function abrirModalNovoSmartphone() {
        const form = document.getElementById('form-nexmon-mobile-device');
        if (form) form.reset();

        const boxResult = document.getElementById('nexmon-mob-pairing-result');
        if (boxResult) boxResult.classList.add('d-none');

        const modalEl = document.getElementById('modalNexmonMobileDevice');
        if (modalEl) {
            const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
            modal.show();
        }
    }

    /**
     * Salva um novo smartphone no Firestore ('nexmon_mobile_devices'), gera o código
     * de pareamento único e calcula seu hash SHA-256 para vinculação segura do app Android.
     */
    async function salvarNovoSmartphone() {
        const user = firebase.auth().currentUser;
        if (!user || !window.currentUserPermissions?.isAdmin) {
            window.mostrarMensagem('Apenas o Administrador Autorizado pode cadastrar smartphones.', 'error');
            return;
        }

        const nome = document.getElementById('nexmon-mob-dev-name')?.value?.trim();
        const responsavel = document.getElementById('nexmon-mob-dev-owner')?.value?.trim();
        const plataforma = document.getElementById('nexmon-mob-dev-platform')?.value || 'Android';
        const modelo = document.getElementById('nexmon-mob-dev-model')?.value?.trim() || (plataforma === 'iOS' ? 'iPhone (iOS)' : 'Android Smartphone');
        const ipLocal = document.getElementById('nexmon-mob-dev-ip')?.value?.trim() || '192.168.1.105:8765';
        const versaoApp = document.getElementById('nexmon-mob-dev-version')?.value?.trim() || (plataforma === 'iOS' ? '1.0.0-ios' : '1.0.0-android');

        if (!nome || !responsavel) {
            window.mostrarMensagem('Preencha o nome do aparelho e o responsável.', 'warning');
            return;
        }

        // Gera identificador único do aparelho e código de pareamento
        const deviceId = 'NXMOB-' + Date.now().toString(36).toUpperCase();
        const pairingCode = gerarCodigoPareamentoAleatorio();
        const pairingCodeHash = await gerarHashSha256(pairingCode);

        const payload = {
            deviceId: deviceId,
            deviceName: nome,
            ownerName: responsavel,
            platform: plataforma,
            deviceModel: modelo,
            localIpEndpoint: ipLocal,
            appVersion: versaoApp,
            status: 'available',
            enrollmentStatus: 'pending',
            pairingCodeHash: pairingCodeHash,
            createdByAdminUid: user.uid,
            createdByAdminEmail: user.email || '',
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            lastSeen: firebase.firestore.FieldValue.serverTimestamp()
        };

        try {
            await window.db.collection(COL_MOBILE_DEVICES).doc(deviceId).set(payload);
            await registrarAuditoriaMobile('REGISTER_MOBILE_DEVICE', deviceId, {
                deviceName: nome,
                ownerName: responsavel,
                localIpEndpoint: ipLocal
            });

            // Exibe o código gerado e o link direto do Web App para abrir no Android ou iPhone
            const boxResult = document.getElementById('nexmon-mob-pairing-result');
            const codeBox = document.getElementById('nexmon-mob-pairing-code-box');
            if (boxResult && codeBox) {
                const appUrl = `${window.location.origin}/nexmon-mobile-app.html?deviceId=${encodeURIComponent(deviceId)}`;
                boxResult.classList.remove('d-none');
                codeBox.innerHTML = `
                    <div><strong>ID do Dispositivo:</strong> ${escaparHtml(deviceId)}</div>
                    <div><strong>Código de Pareamento Único:</strong> <span class="text-warning fw-bold">${escaparHtml(pairingCode)}</span></div>
                    <div><strong>Endpoint Wi-Fi Local (Modo A):</strong> ws://${escaparHtml(ipLocal)}</div>
                    <div class="mt-2 pt-2 border-top border-secondary">
                        <strong>Link Direto para abrir no Celular (Android/iPhone):</strong><br>
                        <a href="${escaparHtml(appUrl)}" target="_blank" class="text-info text-break">${escaparHtml(appUrl)}</a>
                    </div>
                `;
            }

            window.mostrarMensagem(`Smartphone "${nome}" cadastrado com sucesso!`, 'success');
        } catch (err) {
            console.error('[NEXMON Mobile] Erro ao cadastrar smartphone:', err);
            window.mostrarMensagem('Erro ao cadastrar smartphone: ' + err.message, 'error');
        }
    }

    /**
     * Alterna o bloqueio/revogação de um smartphone cadastrado.
     * Se um aparelho for bloqueado, qualquer sessão ativa nele é encerrada imediatamente.
     * @param {string} deviceId ID do smartphone
     */
    async function alternarBloqueioSmartphone(deviceId) {
        const dev = state.devices.find(d => d.id === deviceId);
        if (!dev) return;

        const novoStatus = dev.status === 'blocked' ? 'available' : 'blocked';
        try {
            await window.db.collection(COL_MOBILE_DEVICES).doc(deviceId).update({
                status: novoStatus,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            await registrarAuditoriaMobile(
                novoStatus === 'blocked' ? 'BLOCK_MOBILE_DEVICE' : 'UNBLOCK_MOBILE_DEVICE',
                deviceId,
                { deviceName: dev.deviceName }
            );

            // Se o aparelho bloqueado estiver em sessão ativa, encerra imediatamente
            if (novoStatus === 'blocked' && state.activeSession?.deviceId === deviceId) {
                await encerrarSessaoAtiva('device_revoked');
            }

            window.mostrarMensagem(
                novoStatus === 'blocked' ? 'Smartphone bloqueado.' : 'Smartphone desbloqueado.',
                'info'
            );
        } catch (err) {
            window.mostrarMensagem('Erro ao alterar status do smartphone: ' + err.message, 'error');
        }
    }

    /**
     * Remove um smartphone do cadastro do NEXMON Mobile após confirmação do Administrador.
     * @param {string} deviceId ID do smartphone
     */
    async function removerSmartphone(deviceId) {
        const dev = state.devices.find(d => d.id === deviceId);
        if (!dev) return;
        if (!confirm(`Deseja realmente remover o smartphone "${dev.deviceName}" do NEXMON Mobile?`)) return;

        try {
            if (state.activeSession?.deviceId === deviceId) {
                await encerrarSessaoAtiva('device_removed');
            }
            await window.db.collection(COL_MOBILE_DEVICES).doc(deviceId).delete();
            await registrarAuditoriaMobile('DELETE_MOBILE_DEVICE', deviceId, { deviceName: dev.deviceName });
            window.mostrarMensagem('Smartphone removido com sucesso.', 'success');
        } catch (err) {
            window.mostrarMensagem('Erro ao remover smartphone: ' + err.message, 'error');
        }
    }

    /**
     * Atalho na tabela de dispositivos para selecionar o aparelho e ir direto
     * para a aba "Controle da Câmera".
     * @param {string} deviceId ID do smartphone
     */
    function irParaControleDoAparelho(deviceId) {
        const selectEl = document.getElementById('nexmon-mob-select-device');
        if (selectEl) {
            selectEl.value = deviceId;
            aoSelecionarSmartphone(deviceId);
        }
        const tabBtn = document.getElementById('tab-camera-control-btn');
        if (tabBtn) tabBtn.click();
    }

    // ========================================================================
    // 7. COMUNICAÇÃO E CONTROLE DE SESSÃO DE CÂMERA (MODO A LOCAL & MODO B REMOTO)
    // ========================================================================

    /**
     * Alterna entre o Modo A (Rede Wi-Fi Local Offline - Prioridade 1)
     * e o Modo B (Remoto via Internet - Prioridade 2).
     * @param {string} modo 'local_wifi' ou 'remote_internet'
     */
    function alterarModoConexao(modo) {
        state.connectionMode = modo === 'remote_internet' ? 'remote_internet' : 'local_wifi';

        const localBox = document.getElementById('nexmon-mob-local-config-box');
        if (localBox) {
            localBox.style.display = state.connectionMode === 'local_wifi' ? 'block' : 'none';
        }

        const statMode = document.getElementById('nexmon-mob-stat-mode');
        if (statMode) {
            statMode.textContent = state.connectionMode === 'local_wifi'
                ? 'Modo: Wi-Fi Local (Modo A Offline)'
                : 'Modo: Internet WebRTC (Modo B)';
        }
    }

    /**
     * Testa a conectividade direta na rede Wi-Fi local (Modo A) tentando abrir
     * um socket local com o aplicativo Android na porta informada.
     */
    function testarPingLocal() {
        const endpoint = document.getElementById('nexmon-mob-local-endpoint')?.value?.trim();
        if (!endpoint) {
            window.mostrarMensagem('Informe o IP:Porta do smartphone na rede Wi-Fi local.', 'warning');
            return;
        }

        const statLatency = document.getElementById('nexmon-mob-stat-latency');
        if (statLatency) statLatency.textContent = 'Status: Testando LAN...';

        const inicio = performance.now();
        try {
            const ws = new WebSocket(`ws://${endpoint}`);
            const timeout = setTimeout(() => {
                ws.close();
                if (statLatency) statLatency.textContent = 'Status: Sem resposta na LAN (App Android fechado ou IP diferente)';
                window.mostrarMensagem(`Sem resposta em ws://${endpoint}. Use o botão de Homologação Técnica para simular ou verifique se o App Android está aberto na mesma rede Wi-Fi.`, 'info');
            }, 3000);

            ws.onopen = () => {
                clearTimeout(timeout);
                const rtt = Math.round(performance.now() - inicio);
                ws.send(JSON.stringify({ type: 'NEXMON_PING', timestamp: Date.now() }));
                if (statLatency) statLatency.textContent = `Status: LAN Conectada (${rtt} ms)`;
                window.mostrarMensagem(`Smartphone respondeu na rede Wi-Fi local em ${rtt} ms!`, 'success');
                ws.close();
            };

            ws.onerror = () => {
                clearTimeout(timeout);
                if (statLatency) statLatency.textContent = 'Status: Aguardando App na LAN';
            };
        } catch (err) {
            window.mostrarMensagem('Endereço IP:Porta inválido: ' + err.message, 'error');
        }
    }

    /**
     * Varre todos os smartphones cadastrados verificando quais têm IP de rede local configurado.
     */
    function verificarDispositivosRedeLocal() {
        const comIp = state.devices.filter(d => Boolean(d.localIpEndpoint) && d.status !== 'blocked');
        if (comIp.length === 0) {
            window.mostrarMensagem('Nenhum smartphone cadastrado possui IP local configurado.', 'info');
            return;
        }
        window.mostrarMensagem(
            `${comIp.length} smartphone(s) configurado(s) para Modo A (Rede Wi-Fi Local): ${comIp.map(d => d.deviceName).join(', ')}.`,
            'info'
        );
    }

    /**
     * Solicita o início de uma sessão de câmera no smartphone selecionado.
     * IMPORTANTE (Seção 3 da O.D.):
     * Esta função NÃO liga a câmera clandestinamente. Ela cria uma solicitação
     * com status 'awaiting_user_consent' (Aguardando autorização do proprietário).
     * O vídeo somente começa quando o smartphone envia a confirmação de que o
     * usuário clicou em "AUTORIZAR SESSÃO" na tela do aparelho.
     */
    async function solicitarInicioSessao() {
        const user = firebase.auth().currentUser;
        if (!user || !window.currentUserPermissions?.isAdmin) {
            window.mostrarMensagem('Acesso restrito ao Administrador Autorizado.', 'error');
            return;
        }

        const deviceId = document.getElementById('nexmon-mob-select-device')?.value || state.selectedDeviceId;
        if (!deviceId) {
            window.mostrarMensagem('Selecione um smartphone autorizado antes de solicitar a sessão.', 'warning');
            return;
        }

        const dev = state.devices.find(d => d.id === deviceId);
        if (!dev || dev.status === 'blocked') {
            window.mostrarMensagem('O smartphone selecionado está indisponível ou bloqueado.', 'error');
            return;
        }

        // Encerra qualquer sessão anterior antes de iniciar uma nova
        if (state.activeSession) {
            await encerrarSessaoAtiva('replaced_by_new_session');
        }

        const sessionId = 'SESS-' + Date.now().toString(36).toUpperCase();
        const adminName = window.currentUserPermissions?.nome || user.email || user.uid;
        const localEndpoint = document.getElementById('nexmon-mob-local-endpoint')?.value?.trim() || dev.localIpEndpoint || '';

        // Monta o objeto de sessão inicial em estado de espera por consentimento explícito
        const sessionObj = {
            sessionId: sessionId,
            deviceId: dev.id,
            deviceName: dev.deviceName,
            administratorUid: user.uid,
            administratorName: adminName,
            requestedAt: new Date().toISOString(),
            authorizedAt: null,
            startedAt: null,
            endedAt: null,
            cameraFacing: state.cameraFacing, // 'rear' ou 'front'
            connectionMode: state.connectionMode, // 'local_wifi' ou 'remote_internet'
            localEndpoint: localEndpoint,
            status: 'awaiting_user_consent',
            result: 'Aguardando autorização do usuário no aparelho',
            authorizedByDeviceOwner: false
        };

        state.activeSession = sessionObj;
        atualizarInterfaceSessao('awaiting_user_consent',
            `Solicitação enviada para "${dev.deviceName}". Aguardando o proprietário autorizar na tela do smartphone...`
        );

        // Registra a solicitação no Firestore (quando online) para auditoria e/ou sinalização Modo B
        try {
            if (window.db) {
                await window.db.collection(COL_MOBILE_SESSIONS).doc(sessionId).set(Object.assign({}, sessionObj, {
                    requestedAt: firebase.firestore.FieldValue.serverTimestamp()
                }));
                await registrarAuditoriaMobile('REQUEST_CAMERA_SESSION', dev.id, {
                    sessionId: sessionId,
                    cameraFacing: state.cameraFacing,
                    connectionMode: state.connectionMode
                });
            }
        } catch (err) {
            // Mesmo se estiver sem internet (Modo A Offline puro), a operação continua na rede Wi-Fi local!
            console.info('[NEXMON Mobile] Operando em Modo A Offline (sem conexão com Firestore no momento):', err.message);
            state.activeSession.isLocalOnly = true;
        }

        // Inicia o protocolo de comunicação conforme o modo escolhido
        if (state.connectionMode === 'local_wifi') {
            iniciarSinalizacaoModoALocalWifi(sessionObj);
        } else {
            iniciarSinalizacaoModoBInternet(sessionObj);
        }
    }

    /**
     * MODO A — REDE WI-FI LOCAL (OFFLINE - PRIORIDADE 1)
     * Conecta diretamente ao servidor WebSocket local do aplicativo Android na mesma
     * rede Wi-Fi (ex: ws://192.168.1.105:8765), envia a solicitação de autorização e
     * negocia a transmissão WebRTC localmente sem depender do Firebase para transportar vídeo.
     * Encerra a sessão automaticamente se a conexão Wi-Fi local cair (Seção 2.3 Modo A).
     * @param {object} sessionObj Dados da sessão solicitada
     */
    function iniciarSinalizacaoModoALocalWifi(sessionObj) {
        if (!sessionObj.localEndpoint) {
            window.mostrarMensagem(
                'Modo A selecionado: aguardando confirmação local ou clique em "Simular Resposta do Usuário no Smartphone" para homologar.',
                'info'
            );
            return;
        }

        try {
            const wsUrl = `ws://${sessionObj.localEndpoint}`;
            const ws = new WebSocket(wsUrl);
            state.localWebSocket = ws;

            ws.onopen = () => {
                // Envia o pedido formal de autorização para a tela do aparelho Android via Wi-Fi local
                ws.send(JSON.stringify({
                    type: 'NEXMON_SESSION_REQUEST',
                    sessionId: sessionObj.sessionId,
                    administratorName: sessionObj.administratorName,
                    cameraFacing: sessionObj.cameraFacing,
                    maxDurationSeconds: SESSION_MAX_DURATION_SECONDS
                }));
            };

            ws.onmessage = async (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    await processarMensagemSinalizacaoSmartphone(msg);
                } catch (e) {
                    console.error('[NEXMON Mobile] Erro ao processar mensagem WebSocket LAN:', e);
                }
            };

            ws.onclose = () => {
                // Se a sessão estava ativa na rede local e o Wi-Fi caiu, encerra conforme política (Seção 2.3 Modo A)
                if (state.activeSession && state.activeSession.sessionId === sessionObj.sessionId &&
                    state.activeSession.status === 'active_streaming') {
                    encerrarSessaoAtiva('connection_lost_local_wifi');
                }
            };

            ws.onerror = () => {
                console.info('[NEXMON Mobile] Socket LAN ainda não disponível no IP informado. Escutando também via Firestore/Simulador.');
                // Também escuta o documento da sessão caso o aparelho responda ou o admin use o simulador
                escutarDocumentoSessaoFirestore(sessionObj.sessionId);
            };
        } catch (err) {
            escutarDocumentoSessaoFirestore(sessionObj.sessionId);
        }
    }

    /**
     * MODO B — REMOTO (INTERNET - PRIORIDADE 2)
     * Utiliza o documento da sessão no Cloud Firestore para trocar a resposta de
     * consentimento do usuário e os pacotes de sinalização WebRTC (SDP Offer/Answer e ICE).
     * O vídeo em si trafega criptografado via WebRTC (SRTP) e jamais é armazenado no banco.
     * @param {object} sessionObj Dados da sessão solicitada
     */
    function iniciarSinalizacaoModoBInternet(sessionObj) {
        escutarDocumentoSessaoFirestore(sessionObj.sessionId);
    }

    /**
     * Escuta alterações no documento 'nexmon_mobile_sessions/{sessionId}' para detectar
     * quando o proprietário do smartphone aprova, recusa ou interrompe a sessão,
     * bem como para receber a oferta/resposta WebRTC.
     * @param {string} sessionId ID da sessão ativa
     */
    function escutarDocumentoSessaoFirestore(sessionId) {
        if (!window.db) return;
        if (state.unsubActiveSessionSignal) state.unsubActiveSessionSignal();

        state.unsubActiveSessionSignal = window.db.collection(COL_MOBILE_SESSIONS)
            .doc(sessionId)
            .onSnapshot(async doc => {
                if (!doc.exists || !state.activeSession || state.activeSession.sessionId !== sessionId) return;
                const data = doc.data();

                // Se o usuário recusou no smartphone
                if (data.status === 'rejected_by_user') {
                    await encerrarSessaoAtiva('rejected_by_user');
                    return;
                }

                // Se o usuário clicou no botão de parada imediata no smartphone
                if (data.status === 'stopped_by_user') {
                    await encerrarSessaoAtiva('stopped_by_user');
                    return;
                }

                // Se o proprietário autorizou no smartphone e enviou SDP Offer/Answer
                if (data.authorizedByDeviceOwner && data.sdpOffer && !state.peerConnection) {
                    await processarMensagemSinalizacaoSmartphone({
                        type: 'USER_CONSENT_GRANTED_OFFER',
                        sdpOffer: data.sdpOffer,
                        cameraFacing: data.cameraFacing || state.cameraFacing
                    });
                }
            });
    }

    /**
     * Processa as mensagens recebidas do smartphone Android (seja via WebSocket Local no Modo A
     * ou via Sinalização Remota no Modo B):
     * - USER_CONSENT_REJECTED: O proprietário recusou a abertura da câmera.
     * - USER_STOPPED_STREAM: O proprietário apertou o botão de interromper transmissão.
     * - USER_CONSENT_GRANTED_OFFER: O proprietário aprovou e o aparelho enviou o SDP Offer WebRTC.
     * @param {object} msg Objeto de mensagem de sinalização
     */
    async function processarMensagemSinalizacaoSmartphone(msg) {
        if (!state.activeSession) return;

        if (msg.type === 'USER_CONSENT_REJECTED') {
            await encerrarSessaoAtiva('rejected_by_user');
            return;
        }

        if (msg.type === 'USER_STOPPED_STREAM') {
            await encerrarSessaoAtiva('stopped_by_user');
            return;
        }

        if (msg.type === 'USER_CONSENT_GRANTED_OFFER' && msg.sdpOffer) {
            // Marca o horário exato em que o proprietário do aparelho deu consentimento explícito
            const agoraIso = new Date().toISOString();
            state.activeSession.authorizedByDeviceOwner = true;
            state.activeSession.authorizedAt = agoraIso;
            state.activeSession.startedAt = agoraIso;
            state.activeSession.status = 'active_streaming';

            // Cria a conexão WebRTC correspondente ao modo (LAN sem internet ou Internet com STUN)
            const rtcConfig = state.connectionMode === 'local_wifi' ? RTC_CONFIG_LOCAL_WIFI : RTC_CONFIG_INTERNET;
            const pc = new RTCPeerConnection(rtcConfig);
            state.peerConnection = pc;

            // Quando os frames de vídeo do smartphone chegam via WebRTC, exibe no elemento <video>
            pc.ontrack = (event) => {
                const videoEl = document.getElementById('nexmon-mob-remote-video');
                if (videoEl && event.streams && event.streams[0]) {
                    videoEl.srcObject = event.streams[0];
                    videoEl.style.display = 'block';
                }
            };

            // Monitora o estado da conexão WebRTC para encerrar caso a rede caia
            pc.onconnectionstatechange = () => {
                if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
                    encerrarSessaoAtiva('connection_lost');
                }
            };

            // Recebe a oferta SDP enviada pelo smartphone e gera a resposta (SDP Answer)
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdpOffer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            // Aguarda a coleta dos candidatos ICE (até 1.5s) para que o SDP Answer completo funcione entre PC e Celular
            await new Promise((resolve) => {
                if (pc.iceGatheringState === 'complete') {
                    resolve();
                    return;
                }
                const timeoutId = setTimeout(resolve, 1500);
                pc.onicegatheringstatechange = () => {
                    if (pc.iceGatheringState === 'complete') {
                        clearTimeout(timeoutId);
                        resolve();
                    }
                };
            });

            // Envia a resposta SDP de volta ao smartphone pelo canal ativo (Modo A ou Modo B)
            if (state.localWebSocket && state.localWebSocket.readyState === WebSocket.OPEN) {
                state.localWebSocket.send(JSON.stringify({
                    type: 'NEXMON_SDP_ANSWER',
                    sessionId: state.activeSession.sessionId,
                    sdpAnswer: pc.localDescription
                }));
            } else if (window.db) {
                await window.db.collection(COL_MOBILE_SESSIONS).doc(state.activeSession.sessionId).update({
                    authorizedByDeviceOwner: true,
                    authorizedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    startedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    status: 'active_streaming',
                    result: 'Em transmissão ao vivo (Consentida pelo usuário)',
                    sdpAnswer: {
                        type: pc.localDescription.type,
                        sdp: pc.localDescription.sdp
                    }
                });
            }

            // Atualiza a interface para o estado "TRANSMITINDO AO VIVO" e inicia o timer de expiração
            atualizarInterfaceSessao('active_streaming', 'Transmissão Ao Vivo Autorizada pelo Proprietário');
            iniciarTemporizadorExpiracaoSessao();
            iniciarMonitoramentoQualidadeWebRTC();
        }
    }

    /**
     * Alterna entre a Câmera Traseira ('rear') e a Câmera Frontal ('front').
     * Se houver uma sessão ativa, envia imediatamente o comando de troca de lente
     * para o aplicativo Android e atualiza o registro da sessão.
     * @param {string} facing 'rear' ou 'front'
     */
    async function alternarCameraAtiva(facing) {
        state.cameraFacing = facing === 'front' ? 'front' : 'rear';

        if (!state.activeSession) return;
        state.activeSession.cameraFacing = state.cameraFacing;

        // Envia comando de troca de câmera no Modo A (WebSocket Local)
        if (state.localWebSocket && state.localWebSocket.readyState === WebSocket.OPEN) {
            state.localWebSocket.send(JSON.stringify({
                type: 'NEXMON_SWITCH_CAMERA',
                sessionId: state.activeSession.sessionId,
                cameraFacing: state.cameraFacing
            }));
        }

        // Atualiza no Firestore (Modo B e Histórico)
        if (window.db && !state.activeSession.isLocalOnly) {
            try {
                await window.db.collection(COL_MOBILE_SESSIONS).doc(state.activeSession.sessionId).update({
                    cameraFacing: state.cameraFacing
                });
            } catch (err) {
                console.warn('[NEXMON Mobile] Aviso ao atualizar câmera no Firestore:', err.message);
            }
        }

        window.mostrarMensagem(
            `Câmera alterada para: ${state.cameraFacing === 'front' ? 'Frontal' : 'Traseira'}`,
            'info'
        );
    }

    /**
     * Inicia o cronômetro da sessão ativa e encerra automaticamente a transmissão
     * quando o tempo máximo de autorização (15 minutos) expira, conforme exigido
     * na Seção 2.2 da O.D. ("Encerramento automático da sessão quando a autorização expirar").
     */
    function iniciarTemporizadorExpiracaoSessao() {
        if (state.sessionTimerInterval) clearInterval(state.sessionTimerInterval);

        const inicioMs = Date.now();
        const timerEl = document.getElementById('nexmon-mob-session-timer');

        state.sessionTimerInterval = setInterval(() => {
            const decorridoSeg = Math.floor((Date.now() - inicioMs) / 1000);
            if (decorridoSeg >= SESSION_MAX_DURATION_SECONDS) {
                encerrarSessaoAtiva('authorization_expired');
                return;
            }

            const min = String(Math.floor(decorridoSeg / 60)).padStart(2, '0');
            const seg = String(decorridoSeg % 60).padStart(2, '0');
            const maxMin = String(Math.floor(SESSION_MAX_DURATION_SECONDS / 60)).padStart(2, '0');
            if (timerEl) {
                timerEl.textContent = `${min}:${seg} / ${maxMin}:00`;
            }
        }, 1000);
    }

    /**
     * Coleta periodicamente as estatísticas de qualidade da transmissão WebRTC
     * (resolução do vídeo, taxa de bits em kbps e status da conexão) para exibir
     * nos indicadores da Seção 4.2 da O.D.
     */
    function iniciarMonitoramentoQualidadeWebRTC() {
        if (state.statsInterval) clearInterval(state.statsInterval);

        let ultimoBytes = 0;
        let ultimoTimestamp = performance.now();

        state.statsInterval = setInterval(async () => {
            const videoEl = document.getElementById('nexmon-mob-remote-video');
            const resEl = document.getElementById('nexmon-mob-stat-res');
            const bitrateEl = document.getElementById('nexmon-mob-stat-bitrate');
            const latencyEl = document.getElementById('nexmon-mob-stat-latency');

            if (videoEl && videoEl.videoWidth > 0 && resEl) {
                resEl.textContent = `Resolução: ${videoEl.videoWidth}x${videoEl.videoHeight}`;
            }

            if (state.peerConnection) {
                try {
                    const stats = await state.peerConnection.getStats();
                    stats.forEach(report => {
                        if (report.type === 'inbound-rtp' && report.kind === 'video') {
                            const agora = performance.now();
                            const deltaSeg = (agora - ultimoTimestamp) / 1000;
                            if (deltaSeg > 0 && report.bytesReceived > ultimoBytes) {
                                const kbps = Math.round(((report.bytesReceived - ultimoBytes) * 8) / 1000 / deltaSeg);
                                if (bitrateEl) bitrateEl.textContent = `Qualidade: ${kbps} kbps (Ótima)`;
                            }
                            ultimoBytes = report.bytesReceived;
                            ultimoTimestamp = agora;
                        }
                    });
                    if (latencyEl) {
                        latencyEl.textContent = state.connectionMode === 'local_wifi'
                            ? 'Status: Conectado via Wi-Fi Local'
                            : 'Status: Conectado via WebRTC';
                    }
                } catch (e) {
                    // Ignora erros transitórios de leitura de stats
                }
            }
        }, 1500);
    }

    /**
     * Encerra a sessão de câmera ativa, fecha os canais de mídia WebRTC,
     * notifica o smartphone para desligar o sensor da câmera imediatamente
     * e grava o horário de término e o motivo no Histórico Auditável (Seção 4.3).
     * @param {string} motivo Código do motivo de encerramento
     */
    async function encerrarSessaoAtiva(motivo = 'ended_by_admin') {
        const sessao = state.activeSession;
        encerrarRecursosDeMidiaESinalizacao();

        if (!sessao) {
            atualizarInterfaceSessao('idle', 'Transmissão Ao Vivo Desativada');
            return;
        }

        state.activeSession = null;

        // Mapa de descrições legíveis para o histórico de auditoria (Seção 4.3 da O.D.)
        const mapaResultados = {
            'ended_by_admin': 'Encerrada pelo Administrador',
            'stopped_by_user': 'Interrompida pelo Usuário no Smartphone',
            'rejected_by_user': 'Autorização Recusada pelo Usuário no Aparelho',
            'authorization_expired': 'Encerrada Automaticamente (Autorização Expirou)',
            'connection_lost_local_wifi': 'Encerrada (Perda de Conexão Wi-Fi Local)',
            'connection_lost': 'Encerrada (Queda de Conexão de Rede)',
            'device_revoked': 'Encerrada (Smartphone Bloqueado/Revogado)',
            'device_removed': 'Encerrada (Smartphone Removido)',
            'replaced_by_new_session': 'Substituída por Nova Solicitação'
        };

        const resultadoTexto = mapaResultados[motivo] || 'Sessão Finalizada';

        // Atualiza o registro da sessão no Firestore com horário de término e resultado
        if (window.db && !sessao.isLocalOnly) {
            try {
                await window.db.collection(COL_MOBILE_SESSIONS).doc(sessao.sessionId).update({
                    status: 'ended',
                    endedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    endReason: motivo,
                    result: resultadoTexto
                });
                await registrarAuditoriaMobile('END_CAMERA_SESSION', sessao.deviceId, {
                    sessionId: sessao.sessionId,
                    reason: motivo,
                    result: resultadoTexto
                });
            } catch (err) {
                console.warn('[NEXMON Mobile] Aviso ao gravar encerramento da sessão:', err.message);
            }
        }

        atualizarInterfaceSessao('idle', resultadoTexto);
        window.mostrarMensagem(`Sessão de câmera finalizada: ${resultadoTexto}`, 'info');
    }

    /**
     * Fecha com segurança o RTCPeerConnection, o WebSocket local, os timers
     * e limpa o elemento <video> da tela.
     */
    function encerrarRecursosDeMidiaESinalizacao() {
        if (state.sessionTimerInterval) {
            clearInterval(state.sessionTimerInterval);
            state.sessionTimerInterval = null;
        }
        if (state.statsInterval) {
            clearInterval(state.statsInterval);
            state.statsInterval = null;
        }
        if (state.unsubActiveSessionSignal) {
            state.unsubActiveSessionSignal();
            state.unsubActiveSessionSignal = null;
        }
        if (state.simulatedStreamCleanup) {
            state.simulatedStreamCleanup();
            state.simulatedStreamCleanup = null;
        }
        if (state.localWebSocket) {
            try {
                if (state.localWebSocket.readyState === WebSocket.OPEN) {
                    state.localWebSocket.send(JSON.stringify({ type: 'NEXMON_END_SESSION' }));
                }
                state.localWebSocket.close();
            } catch (e) {}
            state.localWebSocket = null;
        }
        if (state.peerConnection) {
            try { state.peerConnection.close(); } catch (e) {}
            state.peerConnection = null;
        }

        const videoEl = document.getElementById('nexmon-mob-remote-video');
        if (videoEl) {
            if (videoEl.srcObject) {
                videoEl.srcObject.getTracks().forEach(t => t.stop());
            }
            videoEl.srcObject = null;
            videoEl.style.display = 'none';
        }
    }

    /**
     * Atualiza todos os elementos visuais do painel (badges, botões Iniciar/Parar,
     * placeholder do vídeo e indicadores de status) de acordo com a fase da sessão.
     * @param {string} fase 'idle' | 'awaiting_user_consent' | 'active_streaming'
     * @param {string} mensagem Mensagem explicativa exibida ao Administrador
     */
    function atualizarInterfaceSessao(fase, mensagem) {
        const pillState = document.getElementById('nexmon-mob-session-state-pill');
        const liveIndicator = document.getElementById('nexmon-mob-live-indicator');
        const liveTitle = document.getElementById('nexmon-mob-live-title');
        const placeholder = document.getElementById('nexmon-mob-video-placeholder');
        const placeholderIcon = document.getElementById('nexmon-mob-placeholder-icon');
        const placeholderTitle = document.getElementById('nexmon-mob-placeholder-title');
        const placeholderDesc = document.getElementById('nexmon-mob-placeholder-desc');
        const btnStart = document.getElementById('btn-nexmon-mob-start');
        const btnStop = document.getElementById('btn-nexmon-mob-stop');
        const sessionIdEl = document.getElementById('nexmon-mob-current-session-id');
        const timerEl = document.getElementById('nexmon-mob-session-timer');

        if (fase === 'awaiting_user_consent') {
            if (pillState) {
                pillState.className = 'badge bg-warning text-dark';
                pillState.textContent = 'Aguardando Consentimento';
            }
            if (liveIndicator) {
                liveIndicator.className = 'badge bg-warning text-dark';
                liveIndicator.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> AGUARDANDO AUTORIZAÇÃO NO APARELHO';
            }
            if (liveTitle) liveTitle.textContent = state.activeSession?.deviceName || 'Smartphone';
            if (placeholder) placeholder.style.display = 'block';
            if (placeholderIcon) placeholderIcon.className = 'fas fa-bell fa-4x text-warning animate__animated animate__pulse animate__infinite';
            if (placeholderTitle) placeholderTitle.textContent = 'Aguardando Consentimento Explícito do Proprietário';
            if (placeholderDesc) placeholderDesc.textContent = mensagem;
            if (btnStart) btnStart.classList.add('d-none');
            if (btnStop) btnStop.classList.remove('d-none');
            if (sessionIdEl) sessionIdEl.textContent = state.activeSession?.sessionId || '—';
        } else if (fase === 'active_streaming') {
            if (pillState) {
                pillState.className = 'badge bg-success';
                pillState.textContent = 'Transmitindo Ao Vivo';
            }
            if (liveIndicator) {
                liveIndicator.className = 'badge bg-danger';
                liveIndicator.innerHTML = '<i class="fas fa-circle me-1"></i> AO VIVO (AUTORIZADO PELO USUÁRIO)';
            }
            if (liveTitle) {
                const camLabel = state.cameraFacing === 'front' ? 'Câmera Frontal' : 'Câmera Traseira';
                liveTitle.textContent = `${state.activeSession?.deviceName || 'Smartphone'} — ${camLabel}`;
            }
            if (placeholder) placeholder.style.display = 'none';
            if (btnStart) btnStart.classList.add('d-none');
            if (btnStop) btnStop.classList.remove('d-none');
            if (sessionIdEl) sessionIdEl.textContent = state.activeSession?.sessionId || '—';
        } else {
            // Estado 'idle' (Inativo)
            if (pillState) {
                pillState.className = 'badge bg-secondary';
                pillState.textContent = 'Inativa';
            }
            if (liveIndicator) {
                liveIndicator.className = 'badge bg-secondary';
                liveIndicator.innerHTML = '<i class="fas fa-circle me-1"></i> AGUARDANDO SESSÃO';
            }
            if (liveTitle) liveTitle.textContent = 'Nenhuma câmera conectada';
            if (placeholder) placeholder.style.display = 'block';
            if (placeholderIcon) placeholderIcon.className = 'fas fa-mobile-screen-button fa-4x text-secondary';
            if (placeholderTitle) placeholderTitle.textContent = 'Transmissão Ao Vivo Desativada';
            if (placeholderDesc) placeholderDesc.textContent = mensagem || 'Selecione um smartphone cadastrado à esquerda e clique em "Solicitar Autorização de Câmera".';
            if (btnStart) btnStart.classList.remove('d-none');
            if (btnStop) btnStop.classList.add('d-none');
            if (sessionIdEl) sessionIdEl.textContent = '—';
            if (timerEl) timerEl.textContent = '00:00 / 15:00';
        }
    }

    // ========================================================================
    // 8. SIMULADOR DE HOMOLOGAÇÃO TÉCNICA (TESTE DE CONSENTIMENTO & WEBRTC)
    // ========================================================================

    /**
     * Simula a resposta do aplicativo Android NEXMON Mobile para fins de homologação
     * técnica (Seção 9 da O.D.).
     * Permite ao Administrador testar:
     * 1. O diálogo de consentimento explícito do usuário (Autorizar vs. Recusar).
     * 2. O estabelecimento real de um túnel WebRTC (RTCPeerConnection loopback)
     *    transmitindo um stream de vídeo sintético que mostra o indicador de privacidade
     *    do Android, a câmera selecionada (Frontal/Traseira) e o modo de rede.
     */
    async function simularConsentimentoNoAparelho() {
        if (!state.activeSession || state.activeSession.status !== 'awaiting_user_consent') {
            window.mostrarMensagem(
                'Primeiro selecione um smartphone e clique em "Solicitar Autorização de Câmera" para iniciar um pedido de sessão.',
                'warning'
            );
            return;
        }

        const aprovar = confirm(
            `[SIMULADOR DO SMARTPHONE ANDROID: ${state.activeSession.deviceName}]\n\n` +
            `O Administrador "${state.activeSession.administratorName}" está solicitando acesso à ${state.cameraFacing === 'front' ? 'CÂMERA FRONTAL' : 'CÂMERA TRASEIRA'}.\n` +
            `Modo: ${state.connectionMode === 'local_wifi' ? 'Modo A (Rede Wi-Fi Local)' : 'Modo B (Internet WebRTC)'}.\n\n` +
            `Um indicador visível de câmera ativa e o botão "Parar Transmissão" permanecerão na tela do celular.\n\n` +
            `Clique em [OK] para simular que o proprietário AUTORIZOU a sessão, ou [Cancelar] para simular que o proprietário RECUSOU.`
        );

        if (!aprovar) {
            await processarMensagemSinalizacaoSmartphone({ type: 'USER_CONSENT_REJECTED' });
            return;
        }

        // Cria um Canvas HTML5 que gera um MediaStream de vídeo em tempo real (30 FPS)
        // representando a câmera do smartphone Android com indicadores de transparência.
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 540;
        const ctx = canvas.getContext('2d');

        let animAtiva = true;
        function desenharFrameSimulado() {
            if (!animAtiva) return;

            // Fundo estilizado simulando o sensor CameraX
            const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
            if (state.cameraFacing === 'front') {
                grad.addColorStop(0, '#0f2027');
                grad.addColorStop(0.5, '#203a43');
                grad.addColorStop(1, '#2c5364');
            } else {
                grad.addColorStop(0, '#141e30');
                grad.addColorStop(1, '#243b55');
            }
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Grade técnica de enquadramento CameraX
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
            ctx.lineWidth = 1;
            ctx.strokeRect(40, 40, canvas.width - 80, canvas.height - 80);

            // Indicador Verde de Privacidade do Android no topo direito (Seção 3.5 da O.D.)
            ctx.fillStyle = '#2ecc71';
            ctx.beginPath();
            ctx.roundRect(canvas.width - 250, 20, 230, 36, 18);
            ctx.fill();
            ctx.fillStyle = '#000';
            ctx.font = 'bold 14px sans-serif';
            const selDev = state.devices.find(d => d.id === state.activeSession?.deviceId);
            const isIosSim = selDev?.platform === 'iOS' || String(selDev?.deviceModel || '').toLowerCase().includes('iphone');
            ctx.fillText(isIosSim ? '● CÂMERA IPHONE (iOS) ATIVA' : '● CÂMERA ANDROID ATIVA', canvas.width - 232, 43);

            // Informações principais do frame transmitido via WebRTC
            ctx.fillStyle = '#0dcaf0';
            ctx.font = 'bold 26px sans-serif';
            ctx.fillText(`NEXMON MOBILE — ${state.activeSession?.deviceName || 'Android'}`, 60, 110);

            ctx.fillStyle = '#ffffff';
            ctx.font = '20px sans-serif';
            const lenteTxt = state.cameraFacing === 'front' ? 'CÂMERA FRONTAL (LENS_FACING_FRONT)' : 'CÂMERA TRASEIRA (LENS_FACING_BACK)';
            ctx.fillText(`Lente selecionada: ${lenteTxt}`, 60, 160);

            const modoTxt = state.connectionMode === 'local_wifi'
                ? 'Modo A — Rede Wi-Fi Local (Offline LAN / Sem transporte Firebase)'
                : 'Modo B — Remoto via Internet (WebRTC P2P)';
            ctx.fillStyle = '#ffc107';
            ctx.font = '18px sans-serif';
            ctx.fillText(modoTxt, 60, 200);

            ctx.fillStyle = '#adb5bd';
            ctx.font = '16px monospace';
            ctx.fillText(`Sessão: ${state.activeSession?.sessionId || ''} | Consentimento Explícito: APROVADO PELO USUÁRIO`, 60, 250);
            ctx.fillText(`Horário do Frame: ${new Date().toLocaleString('pt-BR')}`, 60, 285);

            // Simulação do botão visível no celular para interrupção imediata
            ctx.fillStyle = 'rgba(220, 53, 69, 0.85)';
            ctx.beginPath();
            ctx.roundRect(60, 420, 430, 50, 8);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 15px sans-serif';
            ctx.fillText('NO APARELHO: [ BOTÃO PARAR TRANSMISSÃO VISÍVEL ]', 80, 450);

            requestAnimationFrame(desenharFrameSimulado);
        }
        desenharFrameSimulado();

        // Captura o stream do Canvas a 30 quadros por segundo e cria o PeerConnection emissor
        const stream = canvas.captureStream(30);
        const senderPc = new RTCPeerConnection(
            state.connectionMode === 'local_wifi' ? RTC_CONFIG_LOCAL_WIFI : RTC_CONFIG_INTERNET
        );
        stream.getTracks().forEach(track => senderPc.addTrack(track, stream));

        state.simulatedStreamCleanup = () => {
            animAtiva = false;
            stream.getTracks().forEach(t => t.stop());
            try { senderPc.close(); } catch (e) {}
        };

        // Troca candidatos ICE diretamente entre o Peer emissor (simulador Android) e o receptor (Painel Nexter)
        senderPc.onicecandidate = e => {
            if (e.candidate && state.peerConnection) {
                state.peerConnection.addIceCandidate(e.candidate).catch(() => {});
            }
        };

        const offer = await senderPc.createOffer();
        await senderPc.setLocalDescription(offer);

        await processarMensagemSinalizacaoSmartphone({
            type: 'USER_CONSENT_GRANTED_OFFER',
            sdpOffer: senderPc.localDescription,
            cameraFacing: state.cameraFacing
        });

        if (state.peerConnection) {
            state.peerConnection.onicecandidate = e => {
                if (e.candidate) {
                    senderPc.addIceCandidate(e.candidate).catch(() => {});
                }
            };
            if (state.peerConnection.localDescription) {
                await senderPc.setRemoteDescription(state.peerConnection.localDescription);
            }
        }
    }

    // ========================================================================
    // 9. RENDERIZAÇÃO DO HISTÓRICO DE ACESSOS E SESSÕES (SEÇÃO 4.3 DA O.D.)
    // ========================================================================

    /**
     * Renderiza a tabela da aba "Histórico de Acessos" exibindo os 8 campos
     * obrigatórios definidos na Seção 4.3 da Ordem de Desenvolvimento:
     * 1. Smartphone utilizado
     * 2. Administrador responsável
     * 3. Data e horário da solicitação
     * 4. Data e horário da autorização
     * 5. Início e término da sessão
     * 6. Tipo de câmera utilizada
     * 7. Tipo de conexão
     * 8. Resultado da operação
     */
    function renderizarTabelaHistorico() {
        const tbody = document.getElementById('nexmon-mob-history-tbody');
        if (!tbody) return;

        if (state.sessions.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center text-muted py-4">
                        Nenhuma sessão de câmera registrada até o momento.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = state.sessions.map(sess => {
            const camBadge = sess.cameraFacing === 'front'
                ? '<span class="badge bg-info text-dark"><i class="fas fa-user me-1"></i>Frontal</span>'
                : '<span class="badge bg-secondary"><i class="fas fa-camera me-1"></i>Traseira</span>';

            const connBadge = sess.connectionMode === 'local_wifi'
                ? '<span class="badge bg-warning text-dark"><i class="fas fa-wifi me-1"></i>Modo A: Wi-Fi Local</span>'
                : '<span class="badge bg-primary"><i class="fas fa-globe me-1"></i>Modo B: Internet</span>';

            let statusColor = 'text-light';
            if (sess.status === 'active_streaming') statusColor = 'text-success fw-bold';
            else if (sess.endReason === 'rejected_by_user' || sess.endReason === 'stopped_by_user') statusColor = 'text-warning fw-bold';

            const inicioStr = formatarDataHora(sess.startedAt);
            const fimStr = formatarDataHora(sess.endedAt);

            return `
                <tr>
                    <td>
                        <div class="fw-bold text-white">${escaparHtml(sess.deviceName || sess.deviceId)}</div>
                        <small class="text-muted font-monospace">${escaparHtml(sess.sessionId)}</small>
                    </td>
                    <td>${escaparHtml(sess.administratorName || sess.administratorUid)}</td>
                    <td>${formatarDataHora(sess.requestedAt)}</td>
                    <td>${sess.authorizedAt ? formatarDataHora(sess.authorizedAt) : '<span class="text-muted">Não autorizado</span>'}</td>
                    <td>
                        <div><small class="text-muted">Início:</small> ${inicioStr}</div>
                        <div><small class="text-muted">Fim:</small> ${fimStr}</div>
                    </td>
                    <td>${camBadge}</td>
                    <td>${connBadge}</td>
                    <td class="${statusColor}">${escaparHtml(sess.result || sess.status)}</td>
                </tr>
            `;
        }).join('');
    }

    /**
     * Recarrega manualmente os dados do painel.
     */
    function recarregarPainel() {
        iniciarListenersTempoReal();
        window.mostrarMensagem('Painel NEXMON Mobile atualizado.', 'info');
    }

    // ========================================================================
    // 10. EXPORTAÇÃO PÚBLICA DO MÓDULO PARA O ESCOPO GLOBAL (window)
    // ========================================================================
    window.NexmonMobile = {
        inicializar: inicializarNexmonMobile,
        limpar: limparNexmonMobile,
        recarregarPainel: recarregarPainel,
        abrirModalNovoSmartphone: abrirModalNovoSmartphone,
        salvarNovoSmartphone: salvarNovoSmartphone,
        alternarBloqueioSmartphone: alternarBloqueioSmartphone,
        removerSmartphone: removerSmartphone,
        irParaControleDoAparelho: irParaControleDoAparelho,
        aoSelecionarSmartphone: aoSelecionarSmartphone,
        alterarModoConexao: alterarModoConexao,
        testarPingLocal: testarPingLocal,
        verificarDispositivosRedeLocal: verificarDispositivosRedeLocal,
        solicitarInicioSessao: solicitarInicioSessao,
        alternarCameraAtiva: alternarCameraAtiva,
        encerrarSessaoAtiva: encerrarSessaoAtiva,
        simularConsentimentoNoAparelho: simularConsentimentoNoAparelho
    };

    window.inicializarNexmonMobile = inicializarNexmonMobile;
    window.limparNexmonMobile = limparNexmonMobile;

})();

