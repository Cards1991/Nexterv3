// =========================================================================
// Módulo NEXMON v1.0 — Monitoramento Técnico e Operacional de Estações
// Arquitetura Isolada no Firestore:
//   - nexmon_devices/{deviceId}
//   - nexmon_activity/{eventId}
//   - nexmon_app_usage/{eventId}
//   - nexmon_audit/{eventId}
//   - nexmon_settings/general
// =========================================================================

(function () {
    let unsubscribeNexmonDevices = null;
    let nexmonStatusRefreshTimer = null;
    let nexmonDevicesCache = [];
    let nexmonSettings = {
        heartbeatInterval: 60,
        offlineThreshold: 120, // 2 minutos conforme Seção 4.2 da O.D.
        agentMinimumVersion: '1.0.0',
        retentionPeriod: 90,
        authorizedAdminUids: [],
        monitoringPolicy: {
            enableAppMonitoring: true,
            enableAggregateInput: true,
            monitoredApps: ['chrome', 'msedge', 'EXCEL', 'WINWORD', 'POWERPNT', 'Teorema', 'AcroRd32', 'explorer'],
            prohibitedCaptures: ['keylogging_content', 'passwords', 'messages', 'banking_data', 'audio', 'video', 'screenshots']
        }
    };

    /**
     * Calcula SHA-256 em hexadecimal no navegador (Web Crypto API)
     */
    async function sha256Hex(message) {
        const msgBuffer = new TextEncoder().encode(message);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * Codifica objeto JSON em Base64URL
     */
    function toBase64Url(str) {
        const b64 = btoa(unescape(encodeURIComponent(str)));
        return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    /**
     * Converte Timestamp do Firestore ou string ISO em objeto Date
     */
    function toDateSafe(val) {
        if (!val) return null;
        if (typeof val.toDate === 'function') return val.toDate();
        if (val.seconds) return new Date(val.seconds * 1000);
        const d = new Date(val);
        return isNaN(d.getTime()) ? null : d;
    }

    /**
     * Formata data/hora em pt-BR
     */
    function formatDateTime(val) {
        const d = toDateSafe(val);
        if (!d) return '—';
        return d.toLocaleString('pt-BR', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
    }

    /**
     * Formata segundos em formato legível (Xh Ym Zs)
     */
    function formatDuration(seconds) {
        const s = Math.max(0, Math.round(Number(seconds) || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const rem = s % 60;
        if (h > 0) return `${h}h ${m}m`;
        if (m > 0) return `${m}m ${rem}s`;
        return `${rem}s`;
    }

    /**
     * Verifica rigorosamente se o usuário logado é o Administrador Autorizado do NEXMON (Seção 3)
     */
    async function validarAcessoAdministradorNexmon() {
        const currentUser = firebase.auth().currentUser;
        if (!currentUser) return { allowed: false, reason: 'Usuário não autenticado.' };

        // 1. Verifica permissão no documento usuarios/{uid}
        const userDoc = await db.collection('usuarios').doc(currentUser.uid).get();
        const isAdmin = userDoc.exists && userDoc.data()?.permissoes?.isAdmin === true;

        if (!isAdmin) {
            return { allowed: false, reason: 'Usuário não possui privilégio de Administrador.' };
        }

        // 2. Carrega configurações do NEXMON para checar lista restrita de UIDs autorizados
        try {
            const settingsDoc = await db.collection('nexmon_settings').doc('general').get();
            if (settingsDoc.exists) {
                const data = settingsDoc.data();
                nexmonSettings = { ...nexmonSettings, ...data };
                const allowedUids = Array.isArray(data.authorizedAdminUids) ? data.authorizedAdminUids.filter(Boolean) : [];
                if (allowedUids.length > 0 && !allowedUids.includes(currentUser.uid)) {
                    return { allowed: false, reason: 'UID atual não consta na lista de administradores autorizados do NEXMON.' };
                }
            } else {
                // Inicializa nexmon_settings/general no primeiro acesso do Administrador Autorizado
                nexmonSettings.authorizedAdminUids = [currentUser.uid];
                await db.collection('nexmon_settings').doc('general').set({
                    ...nexmonSettings,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedByUid: currentUser.uid
                });
            }
        } catch (err) {
            console.warn('[NEXMON] Aviso ao ler nexmon_settings/general:', err);
        }

        // 3. Validação adicional no endpoint backend (/api/nexmon) quando disponível
        try {
            const idToken = await currentUser.getIdToken();
            const resp = await fetch('/api/nexmon', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({ action: 'validateAdmin' })
            });
            if (resp.status === 403) {
                const errJson = await resp.json().catch(() => ({}));
                return { allowed: false, reason: errJson.error || 'Acesso negado pelo servidor.' };
            }
        } catch (_) {
            // Se executado localmente sem rota serverless, mantém validação via Firestore Rules + Auth UID
        }

        return { allowed: true, user: currentUser };
    }

    /**
     * Registra ação administrativa na coleção nexmon_audit (Seção 3 e Seção 6)
     */
    async function registrarAuditoriaNexmon(action, deviceId = 'SYSTEM', metadata = {}) {
        try {
            const currentUser = firebase.auth().currentUser;
            if (!currentUser) return;

            await db.collection('nexmon_audit').add({
                administratorUid: currentUser.uid,
                administratorEmail: currentUser.email || '',
                action,
                deviceId: deviceId || 'SYSTEM',
                timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                metadata: {
                    ...metadata,
                    userAgent: navigator.userAgent,
                    clientTime: new Date().toISOString()
                }
            });
        } catch (err) {
            console.error('[NEXMON] Falha ao registrar auditoria:', err);
        }
    }

    /**
     * Determina o status operacional em tempo real de uma estação (Seção 4.2)
     */
    function calcularStatusEstacao(device) {
        if (!device) return 'offline';
        if (device.status === 'blocked' || device.enrollmentStatus === 'blocked' || device.enrollmentStatus === 'revoked') {
            return 'blocked';
        }
        if (device.enrollmentStatus === 'pending' || (!device.lastSeen && device.status === 'awaiting_first_contact')) {
            return 'awaiting_first_contact';
        }
        if (device.status === 'communication_error') {
            return 'communication_error';
        }

        const lastSeenDate = toDateSafe(device.lastSeen);
        if (!lastSeenDate) {
            return 'awaiting_first_contact';
        }

        const thresholdSec = Number(nexmonSettings.offlineThreshold) || 120;
        const diffSec = (Date.now() - lastSeenDate.getTime()) / 1000;

        return diffSec <= thresholdSec ? 'online' : 'offline';
    }

    /**
     * Retorna configuração visual de badge para cada status (Seção 4.2)
     */
    function obterBadgeStatus(statusKey) {
        const map = {
            'online': {
                badgeClass: 'bg-success',
                icon: 'fa-check-circle',
                label: 'Online'
            },
            'offline': {
                badgeClass: 'bg-secondary',
                icon: 'fa-power-off',
                label: 'Offline'
            },
            'blocked': {
                badgeClass: 'bg-danger',
                icon: 'fa-ban',
                label: 'Bloqueado'
            },
            'awaiting_first_contact': {
                badgeClass: 'bg-info text-dark',
                icon: 'fa-hourglass-half',
                label: 'Aguardando 1º contato'
            },
            'communication_error': {
                badgeClass: 'bg-warning text-dark',
                icon: 'fa-exclamation-triangle',
                label: 'Erro de comunicação'
            }
        };
        return map[statusKey] || map['offline'];
    }

    /**
     * Inicializa a tela principal do NEXMON
     */
    async function inicializarNexmon() {
        console.log('🛰️ Inicializando NEXMON v1.0...');
        limparNexmon();

        const deniedEl = document.getElementById('nexmon-access-denied');
        const contentEl = document.getElementById('nexmon-authorized-content');

        const authResult = await validarAcessoAdministradorNexmon();
        if (!authResult.allowed) {
            if (deniedEl) deniedEl.classList.remove('d-none');
            if (contentEl) contentEl.classList.add('d-none');
            mostrarMensagem(authResult.reason || 'Acesso negado ao NEXMON.', 'error');
            return;
        }

        if (deniedEl) deniedEl.classList.add('d-none');
        if (contentEl) contentEl.classList.remove('d-none');

        const uidBadge = document.getElementById('nexmon-admin-uid-badge');
        if (uidBadge && authResult.user) {
            uidBadge.innerHTML = `<i class="fas fa-user-shield me-1"></i>UID: ${authResult.user.uid.substring(0, 10)}...`;
            uidBadge.title = `Administrador Autorizado: ${authResult.user.email} (${authResult.user.uid})`;
        }

        // Registra acesso administrativo ao módulo
        await registrarAuditoriaNexmon('ACCESS_PANEL', 'SYSTEM', {
            moduleVersion: '1.0.0'
        });

        // Preenche campos de configuração na aba Configurações
        preencherFormularioConfiguracoes();

        // Configura eventos de UI
        configurarEventosNexmon();

        // Inicia listener em tempo real das estações
        iniciarListenerEstacoesNexmon();

        // Carrega histórico e auditoria iniciais
        await carregarHistoricoNexmon();
        await carregarAuditoriaNexmon();
        if (window.NexmonKeyboardAudit && typeof window.NexmonKeyboardAudit.inicializar === 'function') { // Verifica se o módulo de auditoria de teclado está carregado
            await window.NexmonKeyboardAudit.inicializar(); // Inicializa a sincronização e filtros da auditoria de atividade de teclado
        }

        // Atualiza cálculo online/offline a cada 15 segundos
        nexmonStatusRefreshTimer = setInterval(() => {
            if (nexmonDevicesCache.length > 0) {
                atualizarDashboardETabelaNexmon(nexmonDevicesCache);
            }
        }, 15000);
    }

    /**
     * Limpa listeners e timers ao sair da seção NEXMON
     */
    function limparNexmon() {
        if (unsubscribeNexmonDevices) {
            unsubscribeNexmonDevices();
            unsubscribeNexmonDevices = null;
        }
        if (nexmonStatusRefreshTimer) {
            clearInterval(nexmonStatusRefreshTimer);
            nexmonStatusRefreshTimer = null;
        }
        if (window.NexmonKeyboardAudit && typeof window.NexmonKeyboardAudit.limpar === 'function') { // Verifica se há listeners de auditoria de teclado ativos
            window.NexmonKeyboardAudit.limpar(); // Limpa os listeners da coleção nexmon_keyboard_audit ao sair da seção
        }
    }

    /**
     * Configura botões, filtros e formulários do NEXMON
     */
    function configurarEventosNexmon() {
        const btnNova = document.getElementById('nexmon-btn-nova-estacao');
        if (btnNova && !btnNova.dataset.bound) {
            btnNova.addEventListener('click', () => {
                const form = document.getElementById('nexmon-form-enroll');
                if (form) form.reset();
                const keyBox = document.getElementById('nexmon-enrollment-key-box');
                if (keyBox) keyBox.classList.add('d-none');
                const nextNum = String(nexmonDevicesCache.length + 1).padStart(2, '0');
                const idInput = document.getElementById('nexmon-enroll-device-id');
                if (idInput) idInput.value = `ESTACAO-${nextNum}`;
                new bootstrap.Modal(document.getElementById('nexmonModalEnroll')).show();
            });
            btnNova.dataset.bound = 'true';
        }

        const btnSeed3 = document.getElementById('nexmon-btn-seed-3');
        if (btnSeed3 && !btnSeed3.dataset.bound) {
            btnSeed3.addEventListener('click', preCadastrarTresEstacoesIniciais);
            btnSeed3.dataset.bound = 'true';
        }

        const formEnroll = document.getElementById('nexmon-form-enroll');
        if (formEnroll && !formEnroll.dataset.bound) {
            formEnroll.addEventListener('submit', async (e) => {
                e.preventDefault();
                await cadastrarEstacaoNexmon();
            });
            formEnroll.dataset.bound = 'true';
        }

        const btnCopyKey = document.getElementById('nexmon-btn-copy-key');
        if (btnCopyKey && !btnCopyKey.dataset.bound) {
            btnCopyKey.addEventListener('click', () => {
                const output = document.getElementById('nexmon-enrollment-key-output');
                if (output && output.value) {
                    navigator.clipboard.writeText(output.value);
                    mostrarMensagem('Chave de instalação copiada para a área de transferência!', 'success');
                }
            });
            btnCopyKey.dataset.bound = 'true';
        }

        const searchInput = document.getElementById('nexmon-filter-search');
        if (searchInput && !searchInput.dataset.bound) {
            searchInput.addEventListener('input', () => atualizarDashboardETabelaNexmon(nexmonDevicesCache));
            searchInput.dataset.bound = 'true';
        }

        const statusSelect = document.getElementById('nexmon-filter-status');
        if (statusSelect && !statusSelect.dataset.bound) {
            statusSelect.addEventListener('change', () => atualizarDashboardETabelaNexmon(nexmonDevicesCache));
            statusSelect.dataset.bound = 'true';
        }

        const btnRefreshHist = document.getElementById('nexmon-btn-refresh-history');
        if (btnRefreshHist && !btnRefreshHist.dataset.bound) {
            btnRefreshHist.addEventListener('click', carregarHistoricoNexmon);
            btnRefreshHist.dataset.bound = 'true';
        }

        const btnRefreshAudit = document.getElementById('nexmon-btn-refresh-audit');
        if (btnRefreshAudit && !btnRefreshAudit.dataset.bound) {
            btnRefreshAudit.addEventListener('click', carregarAuditoriaNexmon);
            btnRefreshAudit.dataset.bound = 'true';
        }

        const btnUseMyUid = document.getElementById('nexmon-btn-use-my-uid');
        if (btnUseMyUid && !btnUseMyUid.dataset.bound) {
            btnUseMyUid.addEventListener('click', () => {
                const currentUser = firebase.auth().currentUser;
                const input = document.getElementById('nexmon-cfg-admin-uids');
                if (currentUser && input) {
                    const currentList = input.value.split(',').map(s => s.trim()).filter(Boolean);
                    if (!currentList.includes(currentUser.uid)) {
                        currentList.push(currentUser.uid);
                    }
                    input.value = currentList.join(', ');
                }
            });
            btnUseMyUid.dataset.bound = 'true';
        }

        const formSettings = document.getElementById('nexmon-form-settings');
        if (formSettings && !formSettings.dataset.bound) {
            formSettings.addEventListener('submit', async (e) => {
                e.preventDefault();
                await salvarConfiguracoesNexmon();
            });
            formSettings.dataset.bound = 'true';
        }
    }

    /**
     * Inicia o listener em tempo real na coleção nexmon_devices
     */
    function iniciarListenerEstacoesNexmon() {
        if (unsubscribeNexmonDevices) unsubscribeNexmonDevices();

        unsubscribeNexmonDevices = db.collection('nexmon_devices')
            .onSnapshot(snapshot => {
                const devices = [];
                snapshot.forEach(doc => {
                    devices.push({ id: doc.id, ...doc.data() });
                });

                devices.sort((a, b) => (a.deviceId || a.id).localeCompare(b.deviceId || b.id));
                nexmonDevicesCache = devices;

                popularSelectEstacoesHistorico(devices);
                atualizarDashboardETabelaNexmon(devices);
            }, error => {
                console.error('[NEXMON] Erro no listener de estações:', error);
                const tbody = document.getElementById('nexmon-devices-tbody');
                if (tbody) {
                    tbody.innerHTML = `<tr><td colspan="10" class="text-center text-danger py-4">Erro ao sincronizar estações: ${error.message}</td></tr>`;
                }
            });
    }

    /**
     * Popula o filtro de estações na aba de Histórico
     */
    function popularSelectEstacoesHistorico(devices) {
        const select = document.getElementById('nexmon-hist-device');
        if (!select) return;
        const currentVal = select.value;
        let html = '<option value="">Todas as Estações</option>';
        devices.forEach(d => {
            const id = d.deviceId || d.id;
            html += `<option value="${id}">${id} — ${d.hostname || 'Sem Hostname'}</option>`;
        });
        select.innerHTML = html;
        select.value = currentVal;
    }

    /**
     * Atualiza os KPIs do Dashboard (4.1), Alertas de Comunicação e Tabela de Computadores (4.2)
     */
    function atualizarDashboardETabelaNexmon(devices) {
        let total = devices.length;
        let onlineCount = 0;
        let offlineCount = 0;
        let blockedCount = 0;
        let awaitingCount = 0;
        let errorCount = 0;
        let latestContactDate = null;
        let latestContactHost = 'Nenhuma estação';
        const alerts = [];
        const versionsSet = new Set();

        const enriched = devices.map(d => {
            const computedStatus = calcularStatusEstacao(d);
            const lastSeenDate = toDateSafe(d.lastSeen);

            if (computedStatus === 'online') onlineCount++;
            else if (computedStatus === 'blocked') blockedCount++;
            else if (computedStatus === 'awaiting_first_contact') {
                awaitingCount++;
                offlineCount++;
            } else if (computedStatus === 'communication_error') {
                errorCount++;
                offlineCount++;
                alerts.push(`<strong>${d.hostname || d.deviceId}</strong> reportou erro de comunicação: ${d.lastError || 'Falha de rede'}`);
            } else {
                offlineCount++;
                if (lastSeenDate) {
                    const minsOffline = Math.round((Date.now() - lastSeenDate.getTime()) / 60000);
                    if (minsOffline >= 10) {
                        alerts.push(`<strong>${d.hostname || d.deviceId}</strong> está sem comunicação há ${minsOffline} min.`);
                    }
                }
            }

            if (lastSeenDate && (!latestContactDate || lastSeenDate > latestContactDate)) {
                latestContactDate = lastSeenDate;
                latestContactHost = `${d.hostname || d.deviceId} (${d.windowsUser || 'N/A'})`;
            }

            if (d.agentVersion && d.agentVersion !== '—') {
                versionsSet.add(d.agentVersion);
                if (nexmonSettings.agentMinimumVersion && d.agentVersion < nexmonSettings.agentMinimumVersion) {
                    alerts.push(`<strong>${d.hostname || d.deviceId}</strong> está com agente desatualizado (v${d.agentVersion} < v${nexmonSettings.agentMinimumVersion}).`);
                }
            }

            return { ...d, _computedStatus: computedStatus, _lastSeenDate: lastSeenDate };
        });

        // Atualiza KPIs (Seção 4.1)
        const setElText = (id, txt) => {
            const el = document.getElementById(id);
            if (el) el.textContent = txt;
        };

        setElText('nexmon-kpi-total', total);
        setElText('nexmon-kpi-online', onlineCount);
        setElText('nexmon-kpi-offline', offlineCount);
        setElText('nexmon-kpi-awaiting', `${awaitingCount} aguardando 1º contato`);
        setElText('nexmon-kpi-threshold-label', `Janela: ${Math.round((Number(nexmonSettings.offlineThreshold) || 120) / 60)} min`);
        setElText('nexmon-kpi-last-contact', latestContactDate ? latestContactDate.toLocaleTimeString('pt-BR') : '—');
        setElText('nexmon-kpi-last-host', latestContactDate ? `${latestContactHost} em ${latestContactDate.toLocaleDateString('pt-BR')}` : 'Nenhum contato');
        setElText('nexmon-kpi-version', versionsSet.size > 0 ? Array.from(versionsSet).map(v => `v${v}`).join(', ') : `v${nexmonSettings.agentMinimumVersion || '1.0.0'}`);
        setElText('nexmon-kpi-version-status', `Mínima exigida: ${nexmonSettings.agentMinimumVersion || '1.0.0'}`);
        setElText('nexmon-kpi-alerts', alerts.length);
        setElText('nexmon-kpi-blocked', `${blockedCount} bloqueada(s)`);

        // Banner de Alertas de Comunicação
        const alertsBanner = document.getElementById('nexmon-comm-alerts-banner');
        const alertsListEl = document.getElementById('nexmon-comm-alerts-list');
        const alertsBadgeEl = document.getElementById('nexmon-comm-alerts-badge');
        if (alertsBanner && alertsListEl && alertsBadgeEl) {
            if (alerts.length > 0) {
                alertsBanner.classList.remove('d-none');
                alertsBadgeEl.textContent = alerts.length;
                alertsListEl.innerHTML = alerts.slice(0, 4).map(a => `<div>• ${a}</div>`).join('');
            } else {
                alertsBanner.classList.add('d-none');
            }
        }

        // Renderiza Tabela de Estações (Seção 4.2)
        const tbody = document.getElementById('nexmon-devices-tbody');
        if (!tbody) return;

        const searchTerm = (document.getElementById('nexmon-filter-search')?.value || '').toLowerCase().trim();
        const statusFilter = document.getElementById('nexmon-filter-status')?.value || '';

        const filtered = enriched.filter(d => {
            if (statusFilter && d._computedStatus !== statusFilter) return false;
            if (searchTerm) {
                const hay = `${d.deviceId || ''} ${d.hostname || ''} ${d.windowsUser || ''} ${d.operatingSystem || ''} ${d.sector || ''} ${d.stationLabel || ''}`.toLowerCase();
                if (!hay.includes(searchTerm)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="10" class="text-center py-5 text-muted">
                        <i class="fas fa-desktop fa-2x mb-2 d-block opacity-50"></i>
                        Nenhuma estação encontrada. Clique em <strong>"Pré-cadastrar 3 Estações"</strong> ou <strong>"Cadastrar Estação"</strong> para iniciar.
                    </td>
                </tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(d => {
            const devId = d.deviceId || d.id;
            const statusInfo = obterBadgeStatus(d._computedStatus);
            const enrollmentBadge = {
                'enrolled': '<span class="badge bg-success-subtle text-success border border-success-subtle">Ativo / Vinculado</span>',
                'pending': '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Aguardando Instalação</span>',
                'revoked': '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Credencial Revogada</span>',
                'blocked': '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Bloqueado</span>'
            }[d.enrollmentStatus] || `<span class="badge bg-secondary">${d.enrollmentStatus || 'N/A'}</span>`;

            const isBlocked = d._computedStatus === 'blocked';

            return `
                <tr>
                    <td>
                        <div class="fw-bold text-dark d-flex align-items-center gap-2">
                            <i class="fas fa-desktop ${d._computedStatus === 'online' ? 'text-success' : 'text-muted'}"></i>
                            <span>${d.hostname || 'Não identificado'}</span>
                        </div>
                        <small class="text-muted">${d.stationLabel || d.sector || 'Estação Corporativa'}</small>
                    </td>
                    <td><code class="fw-bold text-primary">${devId}</code></td>
                    <td>
                        <span class="fw-semibold"><i class="fab fa-windows text-secondary me-1"></i>${d.windowsUser || '—'}</span>
                    </td>
                    <td><small>${d.operatingSystem || 'Windows 10/11'}</small></td>
                    <td><span class="badge bg-light text-dark border">v${d.agentVersion || '1.0.0'}</span></td>
                    <td>
                        <div class="small fw-semibold">${formatDateTime(d.lastSeen)}</div>
                        ${d.currentApp ? `<small class="text-info"><i class="fas fa-window-maximize me-1"></i>Em foco: ${d.currentApp}</small>` : ''}
                    </td>
                    <td>
                        <span class="badge ${statusInfo.badgeClass}">
                            <i class="fas ${statusInfo.icon} me-1"></i>${statusInfo.label}
                        </span>
                    </td>
                    <td><small>${formatDateTime(d.installedAt || d.createdAt)}</small></td>
                    <td>${enrollmentBadge}</td>
                    <td class="text-end">
                        <div class="btn-group btn-group-sm">
                            <button class="btn btn-outline-primary" onclick="window.abrirDetalhesEstacaoNexmon('${devId}')" title="Consultar Detalhes e Histórico da Estação">
                                <i class="fas fa-search-plus"></i>
                            </button>
                            <button class="btn btn-outline-dark" onclick="window.reemitirCredencialNexmon('${devId}')" title="Gerar Nova Credencial de Instalação">
                                <i class="fas fa-key"></i>
                            </button>
                            <button class="btn ${isBlocked ? 'btn-outline-success' : 'btn-outline-warning'}" onclick="window.alternarBloqueioEstacaoNexmon('${devId}', ${!isBlocked})" title="${isBlocked ? 'Desbloquear Estação' : 'Bloquear Estação'}">
                                <i class="fas ${isBlocked ? 'fa-unlock' : 'fa-ban'}"></i>
                            </button>
                            <button class="btn btn-outline-danger" onclick="window.removerEstacaoNexmon('${devId}')" title="Remover Estação">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    /**
     * Emite uma credencial individual para um deviceId (via backend /api/nexmon ou fallback REST Identity Toolkit)
     */
    async function emitirCredencialDispositivo(deviceId) {
        const currentUser = firebase.auth().currentUser;
        const idToken = await currentUser.getIdToken();

        // Tenta via endpoint serverless /api/nexmon primeiro
        try {
            const resp = await fetch('/api/nexmon', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({
                    action: 'issueDeviceCredential',
                    payload: { deviceId }
                })
            });
            if (resp.ok) {
                return await resp.json();
            }
        } catch (_) {
            //Continua para provisionamento via Identity Toolkit REST API
        }

        // Provisionamento direto via Firebase Identity Toolkit REST API (sem deslogar o admin no navegador)
        const apiKey = window.__FIREBASE_CONFIG__?.apiKey;
        const projectId = window.__FIREBASE_CONFIG__?.projectId || 'sys-rh-d5f0d';

        const randomBytes = new Uint8Array(24);
        crypto.getRandomValues(randomBytes);
        const deviceSecret = Array.from(randomBytes).map(b => b.toString(16).padStart(2, '0')).join('');
        const cleanId = deviceId.toLowerCase().replace(/[^a-z0-9]/g, '');
        const deviceEmail = `agent.${cleanId}.${Date.now()}@nexmon-device.internal`;

        const signUpRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: deviceEmail,
                    password: deviceSecret,
                    returnSecureToken: true
                })
            }
        );

        if (!signUpRes.ok) {
            throw new Error('Não foi possível criar a credencial individual do dispositivo no Firebase Auth.');
        }

        const signUpData = await signUpRes.json();
        const enrollmentTokenHash = await sha256Hex(deviceSecret);

        const bundleObj = {
            v: '1.0',
            projectId,
            apiKey,
            deviceId,
            agentAuthUid: signUpData.localId,
            deviceEmail,
            deviceSecret,
            enrollmentTokenHash
        };

        const enrollmentKey = `NXM1-${toBase64Url(JSON.stringify(bundleObj))}`;

        return {
            success: true,
            deviceId,
            agentAuthUid: signUpData.localId,
            enrollmentTokenHash,
            enrollmentKey
        };
    }

    /**
     * Cadastra uma nova estação no Firestore e exibe a Chave de Instalação Individual
     */
    async function cadastrarEstacaoNexmon() {
        const btn = document.getElementById('nexmon-btn-submit-enroll');
        const deviceId = (document.getElementById('nexmon-enroll-device-id')?.value || '').trim().toUpperCase();
        const hostname = (document.getElementById('nexmon-enroll-hostname')?.value || '').trim().toUpperCase();
        const sector = (document.getElementById('nexmon-enroll-sector')?.value || '').trim();
        const stationLabel = (document.getElementById('nexmon-enroll-label')?.value || '').trim();

        if (!deviceId || !hostname) {
            mostrarMensagem('Informe o Identificador Único e o Nome do Computador.', 'warning');
            return;
        }

        try {
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Emitindo Credencial...';
            }

            const cred = await emitirCredencialDispositivo(deviceId);

            const docData = {
                deviceId,
                hostname,
                windowsUser: 'Aguardando agente...',
                operatingSystem: 'Windows 10/11',
                agentVersion: '1.0.0',
                status: 'awaiting_first_contact',
                lastSeen: null,
                installedAt: null,
                lastBoot: null,
                enrollmentStatus: 'pending',
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                sector: sector || 'Geral',
                stationLabel: stationLabel || hostname,
                agentAuthUid: cred.agentAuthUid,
                enrollmentTokenHash: cred.enrollmentTokenHash,
                enrollmentKeyPreview: cred.enrollmentKey
            };

            await db.collection('nexmon_devices').doc(deviceId).set(docData, { merge: true });

            await registrarAuditoriaNexmon('ENROLL_DEVICE_CREATED', deviceId, {
                hostname,
                sector,
                agentAuthUid: cred.agentAuthUid
            });

            const keyBox = document.getElementById('nexmon-enrollment-key-box');
            const keyOutput = document.getElementById('nexmon-enrollment-key-output');
            if (keyBox && keyOutput) {
                keyOutput.value = cred.enrollmentKey;
                keyBox.classList.remove('d-none');
            }

            mostrarMensagem(`Estação ${deviceId} cadastrada com credencial individual!`, 'success');
        } catch (error) {
            console.error('[NEXMON] Erro ao cadastrar estação:', error);
            mostrarMensagem(`Erro ao cadastrar estação: ${error.message}`, 'error');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-key me-1"></i> Cadastrar e Gerar Credencial';
            }
        }
    }

    /**
     * Pré-cadastra as 3 estações do escopo inicial (ESTACAO-01, ESTACAO-02, ESTACAO-03)
     */
    async function preCadastrarTresEstacoesIniciais() {
        if (!confirm('Deseja cadastrar/verificar as 3 estações do escopo inicial (ESTACAO-01, ESTACAO-02 e ESTACAO-03) com credenciais individuais?')) {
            return;
        }

        const btn = document.getElementById('nexmon-btn-seed-3');
        try {
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Provisionando 3 Estações...';
            }

            const estacoesPadrao = [
                { deviceId: 'ESTACAO-01', hostname: 'CRIVAL-ESTACAO-01', sector: 'Administração / RH', label: 'Computador Corporativo 01' },
                { deviceId: 'ESTACAO-02', hostname: 'CRIVAL-ESTACAO-02', sector: 'Departamento Pessoal', label: 'Computador Corporativo 02' },
                { deviceId: 'ESTACAO-03', hostname: 'CRIVAL-ESTACAO-03', sector: 'Controladoria / Financeiro', label: 'Computador Corporativo 03' }
            ];

            let criadas = 0;
            for (const est of estacoesPadrao) {
                const existing = await db.collection('nexmon_devices').doc(est.deviceId).get();
                if (!existing.exists) {
                    const cred = await emitirCredencialDispositivo(est.deviceId);
                    await db.collection('nexmon_devices').doc(est.deviceId).set({
                        deviceId: est.deviceId,
                        hostname: est.hostname,
                        windowsUser: 'Aguardando agente...',
                        operatingSystem: 'Windows 10/11 Pro',
                        agentVersion: '1.0.0',
                        status: 'awaiting_first_contact',
                        lastSeen: null,
                        installedAt: null,
                        lastBoot: null,
                        enrollmentStatus: 'pending',
                        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                        sector: est.sector,
                        stationLabel: est.label,
                        agentAuthUid: cred.agentAuthUid,
                        enrollmentTokenHash: cred.enrollmentTokenHash,
                        enrollmentKeyPreview: cred.enrollmentKey
                    });
                    criadas++;
                }
            }

            await registrarAuditoriaNexmon('PROVISION_INITIAL_3_STATIONS', 'ALL', { createdCount: criadas });
            mostrarMensagem(criadas > 0 ? `${criadas} estação(ões) provisionada(s) com sucesso!` : 'As 3 estações iniciais já estão cadastradas.', 'success');
        } catch (error) {
            console.error('[NEXMON] Erro ao pré-cadastrar 3 estações:', error);
            mostrarMensagem(`Erro ao provisionar estações: ${error.message}`, 'error');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-layer-group me-1"></i> Pré-cadastrar 3 Estações';
            }
        }
    }

    /**
     * Reemite / revoga a credencial anterior e gera uma nova chave individual para a estação
     */
    async function reemitirCredencialNexmon(deviceId) {
        const dev = nexmonDevicesCache.find(d => (d.deviceId || d.id) === deviceId);
        if (!dev) return;

        // Se já possui chave pendente e o usuário quiser apenas visualizar ou regerar
        if (dev.enrollmentKeyPreview && dev.enrollmentStatus === 'pending') {
            const usarExistente = confirm(`A estação ${deviceId} já possui uma chave de instalação pendente.\n\nClique em OK para visualizar a chave atual, ou Cancelar se desejar REVOGAR a atual e emitir uma nova.`);
            if (usarExistente) {
                abrirModalComChave(dev.deviceId, dev.hostname, dev.sector, dev.stationLabel, dev.enrollmentKeyPreview);
                return;
            }
        } else {
            if (!confirm(`Deseja emitir uma nova credencial individual para ${deviceId} (${dev.hostname})?\n\nA credencial anterior será revogada imediatamente.`)) {
                return;
            }
        }

        try {
            mostrarMensagem(`Gerando nova credencial individual para ${deviceId}...`, 'info');
            const cred = await emitirCredencialDispositivo(deviceId);

            await db.collection('nexmon_devices').doc(deviceId).update({
                enrollmentStatus: 'pending',
                status: 'awaiting_first_contact',
                agentAuthUid: cred.agentAuthUid,
                enrollmentTokenHash: cred.enrollmentTokenHash,
                enrollmentKeyPreview: cred.enrollmentKey,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            await registrarAuditoriaNexmon('REISSUE_DEVICE_CREDENTIAL', deviceId, {
                newAgentAuthUid: cred.agentAuthUid
            });

            abrirModalComChave(deviceId, dev.hostname, dev.sector, dev.stationLabel, cred.enrollmentKey);
            mostrarMensagem(`Nova credencial emitida para ${deviceId}.`, 'success');
        } catch (error) {
            console.error('[NEXMON] Erro ao reemitir credencial:', error);
            mostrarMensagem(`Falha ao emitir credencial: ${error.message}`, 'error');
        }
    }

    function abrirModalComChave(deviceId, hostname, sector, label, enrollmentKey) {
        document.getElementById('nexmon-enroll-device-id').value = deviceId || '';
        document.getElementById('nexmon-enroll-hostname').value = hostname || '';
        document.getElementById('nexmon-enroll-sector').value = sector || '';
        document.getElementById('nexmon-enroll-label').value = label || '';

        const keyBox = document.getElementById('nexmon-enrollment-key-box');
        const keyOutput = document.getElementById('nexmon-enrollment-key-output');
        if (keyBox && keyOutput) {
            keyOutput.value = enrollmentKey;
            keyBox.classList.remove('d-none');
        }
        new bootstrap.Modal(document.getElementById('nexmonModalEnroll')).show();
    }

    /**
     * Bloqueia ou desbloqueia uma estação (revogação imediata de comunicação nas Security Rules)
     */
    async function alternarBloqueioEstacaoNexmon(deviceId, bloquear) {
        const acaoTexto = bloquear ? 'BLOQUEAR e revogar o acesso' : 'DESBLOQUEAR e reativar o acesso';
        if (!confirm(`Confirma que deseja ${acaoTexto} da estação ${deviceId}?`)) return;

        try {
            const updatePayload = bloquear
                ? {
                    status: 'blocked',
                    enrollmentStatus: 'revoked',
                    blockedAt: firebase.firestore.FieldValue.serverTimestamp()
                }
                : {
                    status: 'offline',
                    enrollmentStatus: 'enrolled',
                    unblockedAt: firebase.firestore.FieldValue.serverTimestamp()
                };

            await db.collection('nexmon_devices').doc(deviceId).update(updatePayload);

            await db.collection('nexmon_activity').add({
                deviceId,
                eventType: 'status_change',
                timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                metadata: {
                    newStatus: updatePayload.status,
                    newEnrollmentStatus: updatePayload.enrollmentStatus,
                    changedByAdmin: firebase.auth().currentUser?.email || 'Admin'
                }
            });

            await registrarAuditoriaNexmon(bloquear ? 'BLOCK_AND_REVOKE_DEVICE' : 'UNBLOCK_DEVICE', deviceId, updatePayload);
            mostrarMensagem(`Estação ${deviceId} ${bloquear ? 'bloqueada' : 'desbloqueada'} com sucesso.`, 'info');
        } catch (error) {
            console.error('[NEXMON] Erro ao alterar bloqueio:', error);
            mostrarMensagem(`Erro ao alterar status da estação: ${error.message}`, 'error');
        }
    }

    /**
     * Remove uma estação cadastrada
     */
    async function removerEstacaoNexmon(deviceId) {
        if (!confirm(`Tem certeza que deseja REMOVER a estação ${deviceId} do NEXMON?`)) return;

        try {
            await db.collection('nexmon_devices').doc(deviceId).delete();
            await registrarAuditoriaNexmon('DELETE_DEVICE', deviceId, {});
            mostrarMensagem(`Estação ${deviceId} removida com sucesso.`, 'success');
        } catch (error) {
            console.error('[NEXMON] Erro ao remover estação:', error);
            mostrarMensagem(`Erro ao remover estação: ${error.message}`, 'error');
        }
    }

    /**
     * Abre o modal de Detalhamento Individual da Estação (Seção 4.3)
     */
    async function abrirDetalhesEstacaoNexmon(deviceId) {
        const dev = nexmonDevicesCache.find(d => (d.deviceId || d.id) === deviceId);
        if (!dev) {
            mostrarMensagem('Estação não encontrada.', 'error');
            return;
        }

        const modalEl = document.getElementById('nexmonModalDetail');
        const bodyEl = document.getElementById('nexmon-detail-body');
        const titleEl = document.getElementById('nexmon-detail-title');
        const actionsLeftEl = document.getElementById('nexmon-detail-actions-left');

        const computedStatus = calcularStatusEstacao(dev);
        const statusBadge = obterBadgeStatus(computedStatus);

        if (titleEl) {
            titleEl.innerHTML = `<i class="fas fa-desktop text-info me-2"></i>Estação: ${dev.hostname || deviceId} <span class="badge ${statusBadge.badgeClass} ms-2">${statusBadge.label}</span>`;
        }

        if (bodyEl) {
            bodyEl.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div><p class="mt-2 text-muted">Consultando telemetria e histórico da estação...</p></div>';
        }

        new bootstrap.Modal(modalEl).show();

        try {
            // Consulta eventos recentes de atividade e uso de aplicativos da estação
            const [actSnap, appSnap] = await Promise.all([
                db.collection('nexmon_activity').where('deviceId', '==', deviceId).limit(50).get(),
                db.collection('nexmon_app_usage').where('deviceId', '==', deviceId).limit(50).get()
            ]);

            const activities = actSnap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (toDateSafe(b.timestamp) || 0) - (toDateSafe(a.timestamp) || 0));

            const appUsages = appSnap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (toDateSafe(b.startedAt) || 0) - (toDateSafe(a.startedAt) || 0));

            const falhas = activities.filter(a => a.eventType === 'connection_error');

            // Agregação de tempo por aplicativo
            const appTotals = {};
            appUsages.forEach(u => {
                const name = u.applicationName || 'Desconhecido';
                appTotals[name] = (appTotals[name] || 0) + (Number(u.durationSeconds) || 0);
            });

            const activeSec = Number(dev.activeSeconds) || 0;
            const idleSec = Number(dev.idleSeconds) || 0;
            const keystrokesCount = Number(dev.keystrokesCount) || 0;
            const runningApps = Array.isArray(dev.runningCorporateApps) ? dev.runningCorporateApps : (dev.currentApp ? [dev.currentApp] : []);

            bodyEl.innerHTML = `
                <!-- Linha 1: Identificação Técnica e Tempo de Atividade -->
                <div class="row g-3 mb-4">
                    <div class="col-md-6">
                        <div class="card h-100 border">
                            <div class="card-header bg-light fw-bold small text-uppercase">
                                <i class="fas fa-id-card text-primary me-1"></i> Identificação da Estação
                            </div>
                            <div class="card-body small">
                                <div class="row mb-2"><div class="col-5 text-muted">Identificador (deviceId):</div><div class="col-7 fw-bold font-monospace">${deviceId}</div></div>
                                <div class="row mb-2"><div class="col-5 text-muted">Hostname:</div><div class="col-7 fw-bold">${dev.hostname || '—'}</div></div>
                                <div class="row mb-2"><div class="col-5 text-muted">Usuário Conectado:</div><div class="col-7 fw-semibold text-primary">${dev.windowsUser || '—'}</div></div>
                                <div class="row mb-2"><div class="col-5 text-muted">Sistema Operacional:</div><div class="col-7">${dev.operatingSystem || 'Windows'}</div></div>
                                <div class="row mb-2"><div class="col-5 text-muted">Versão do Agente:</div><div class="col-7"><span class="badge bg-dark">v${dev.agentVersion || '1.0.0'}</span></div></div>
                                <div class="row mb-2"><div class="col-5 text-muted">Situação do Cadastro:</div><div class="col-7 fw-semibold">${dev.enrollmentStatus || '—'}</div></div>
                                <div class="row mb-2"><div class="col-5 text-muted">Data de Instalação:</div><div class="col-7">${formatDateTime(dev.installedAt || dev.createdAt)}</div></div>
                                <div class="row mb-0"><div class="col-5 text-muted">Último Boot do Windows:</div><div class="col-7">${formatDateTime(dev.lastBoot)}</div></div>
                            </div>
                        </div>
                    </div>

                    <div class="col-md-6">
                        <div class="card h-100 border">
                            <div class="card-header bg-light fw-bold small text-uppercase">
                                <i class="fas fa-chart-bar text-success me-1"></i> Atividade, Inatividade e Aplicativos em Execução
                            </div>
                            <div class="card-body small">
                                <div class="row g-2 text-center mb-3">
                                    <div class="col-4">
                                        <div class="p-2 border rounded bg-success bg-opacity-10">
                                            <div class="text-muted" style="font-size:11px;">TEMPO ATIVO</div>
                                            <div class="fw-bold text-success fs-6">${formatDuration(activeSec)}</div>
                                        </div>
                                    </div>
                                    <div class="col-4">
                                        <div class="p-2 border rounded bg-secondary bg-opacity-10">
                                            <div class="text-muted" style="font-size:11px;">TEMPO INATIVO</div>
                                            <div class="fw-bold text-secondary fs-6">${formatDuration(idleSec)}</div>
                                        </div>
                                    </div>
                                    <div class="col-4">
                                        <div class="p-2 border rounded bg-primary bg-opacity-10" title="Apenas contagem numérica agregada, sem captura de teclas individuais (LGPD)">
                                            <div class="text-muted" style="font-size:11px;">EVENTOS TECLADO (AGREG.)</div>
                                            <div class="fw-bold text-primary fs-6">${keystrokesCount.toLocaleString('pt-BR')}</div>
                                        </div>
                                    </div>
                                </div>
                                <div class="mb-2">
                                    <strong>Última Comunicação (Heartbeat):</strong> ${formatDateTime(dev.lastSeen)}
                                </div>
                                <div class="mb-2">
                                    <strong>Aplicativo em Foco Atual:</strong>
                                    <span class="badge bg-info text-dark">${dev.currentApp || 'Nenhum reportado'}</span>
                                </div>
                                <div>
                                    <strong>Aplicativos Corporativos em Execução:</strong>
                                    <div class="mt-1 d-flex flex-wrap gap-1">
                                        ${runningApps.length > 0
                                            ? runningApps.map(app => `<span class="badge bg-light text-dark border"><i class="fas fa-window-restore text-primary me-1"></i>${app}</span>`).join('')
                                            : '<span class="text-muted">Nenhum aplicativo monitorado ativo no momento</span>'}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Linha 2: Histórico de Conexões / Falhas e Uso de Aplicativos -->
                <div class="row g-3">
                    <div class="col-lg-7">
                        <div class="card border">
                            <div class="card-header bg-light fw-bold small text-uppercase d-flex justify-content-between">
                                <span><i class="fas fa-exchange-alt text-primary me-1"></i> Histórico de Conexões, Contatos e Falhas (${activities.length})</span>
                                ${falhas.length > 0 ? `<span class="badge bg-danger">${falhas.length} falha(s)</span>` : '<span class="badge bg-success">0 falhas</span>'}
                            </div>
                            <div class="card-body p-0">
                                <div class="table-responsive" style="max-height: 280px;">
                                    <table class="table table-sm table-striped mb-0 small">
                                        <thead class="table-light sticky-top">
                                            <tr>
                                                <th>Data / Hora</th>
                                                <th>Tipo</th>
                                                <th>Detalhes</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${activities.length === 0
                                                ? '<tr><td colspan="3" class="text-center py-3 text-muted">Nenhum evento registrado para esta estação ainda.</td></tr>'
                                                : activities.map(a => `
                                                    <tr>
                                                        <td>${formatDateTime(a.timestamp)}</td>
                                                        <td><span class="badge ${a.eventType === 'connection_error' ? 'bg-danger' : a.eventType === 'boot' ? 'bg-info text-dark' : 'bg-secondary'}">${a.eventType}</span></td>
                                                        <td><code>${JSON.stringify(a.metadata || {})}</code></td>
                                                    </tr>
                                                `).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="col-lg-5">
                        <div class="card border">
                            <div class="card-header bg-light fw-bold small text-uppercase">
                                <i class="fas fa-stopwatch text-info me-1"></i> Duração de Aplicativos Monitorados
                            </div>
                            <div class="card-body p-0">
                                <div class="table-responsive" style="max-height: 280px;">
                                    <table class="table table-sm table-striped mb-0 small">
                                        <thead class="table-light sticky-top">
                                            <tr>
                                                <th>Aplicativo Corporativo</th>
                                                <th class="text-end">Tempo Acumulado</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${Object.keys(appTotals).length === 0
                                                ? '<tr><td colspan="2" class="text-center py-3 text-muted">Sem registros de duração de aplicativos.</td></tr>'
                                                : Object.entries(appTotals)
                                                    .sort(([, a], [, b]) => b - a)
                                                    .map(([app, secs]) => `
                                                        <tr>
                                                            <td class="fw-semibold"><i class="fas fa-cube text-secondary me-1"></i>${app}</td>
                                                            <td class="text-end fw-bold">${formatDuration(secs)}</td>
                                                        </tr>
                                                    `).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            if (actionsLeftEl) {
                actionsLeftEl.innerHTML = `
                    <button type="button" class="btn btn-outline-primary btn-sm" onclick="window.simularHeartbeatEstacaoNexmon('${deviceId}')">
                        <i class="fas fa-satellite-dish me-1"></i> Testar / Simular Comunicação da Estação
                    </button>
                `;
            }

            await registrarAuditoriaNexmon('VIEW_DEVICE_DETAIL', deviceId, {});
        } catch (error) {
            console.error('[NEXMON] Erro ao detalhar estação:', error);
            if (bodyEl) {
                bodyEl.innerHTML = `<div class="alert alert-danger">Erro ao carregar detalhes: ${error.message}</div>`;
            }
        }
    }

    /**
     * Permite ao administrador testar/homologar o fluxo de recepção de telemetria de uma estação (Fase 6)
     */
    async function simularHeartbeatEstacaoNexmon(deviceId) {
        try {
            const dev = nexmonDevicesCache.find(d => (d.deviceId || d.id) === deviceId);
            if (!dev) return;
            if (dev.status === 'blocked' || dev.enrollmentStatus === 'revoked') {
                mostrarMensagem('Estação bloqueada/revogada: comunicação recusada.', 'warning');
                return;
            }

            const now = firebase.firestore.FieldValue.serverTimestamp();
            const activeInc = (Number(dev.activeSeconds) || 0) + 60;
            const idleInc = Number(dev.idleSeconds) || 15;
            const keysInc = (Number(dev.keystrokesCount) || 0) + 140;

            await db.collection('nexmon_devices').doc(deviceId).update({
                status: 'online',
                enrollmentStatus: 'enrolled',
                windowsUser: dev.windowsUser && dev.windowsUser !== 'Aguardando agente...' ? dev.windowsUser : 'CORP\\usuario.crival',
                operatingSystem: dev.operatingSystem || 'Windows 11 Pro 23H2',
                agentVersion: '1.0.0',
                lastSeen: now,
                installedAt: dev.installedAt || now,
                lastBoot: dev.lastBoot || now,
                activeSeconds: activeInc,
                idleSeconds: idleInc,
                keystrokesCount: keysInc,
                currentApp: 'EXCEL.EXE',
                runningCorporateApps: ['EXCEL.EXE', 'chrome.exe', 'Teorema.exe']
            });

            await db.collection('nexmon_activity').add({
                deviceId,
                eventType: 'heartbeat',
                timestamp: now,
                metadata: {
                    agentVersion: '1.0.0',
                    activeSecondsDelta: 60,
                    idleSecondsDelta: 0,
                    aggregateKeyEventsDelta: 140,
                    status: 'online'
                }
            });

            await db.collection('nexmon_app_usage').add({
                deviceId,
                applicationName: 'EXCEL.EXE',
                startedAt: new Date(Date.now() - 60000).toISOString(),
                endedAt: new Date().toISOString(),
                durationSeconds: 60
            });

            mostrarMensagem(`Comunicação de teste recebida para ${deviceId}!`, 'success');
            await carregarHistoricoNexmon();
            const modalEl = document.getElementById('nexmonModalDetail');
            if (modalEl && modalEl.classList.contains('show')) {
                const inst = bootstrap.Modal.getInstance(modalEl);
                if (inst) inst.hide();
                setTimeout(() => abrirDetalhesEstacaoNexmon(deviceId), 300);
            }
        } catch (error) {
            console.error('[NEXMON] Erro ao testar heartbeat:', error);
            mostrarMensagem(`Erro no teste: ${error.message}`, 'error');
        }
    }

    /**
     * Carrega o Histórico de Atividade (nexmon_activity) e Aplicativos (nexmon_app_usage) (Seção 4.4)
     */
    async function carregarHistoricoNexmon() {
        const actTbody = document.getElementById('nexmon-activity-tbody');
        const appTbody = document.getElementById('nexmon-appusage-tbody');
        const deviceFilter = document.getElementById('nexmon-hist-device')?.value || '';
        const typeFilter = document.getElementById('nexmon-hist-type')?.value || '';

        if (!actTbody || !appTbody) return;

        try {
            let actQuery = db.collection('nexmon_activity').limit(100);
            let appQuery = db.collection('nexmon_app_usage').limit(100);

            const [actSnap, appSnap] = await Promise.all([actQuery.get(), appQuery.get()]);

            let activities = actSnap.docs.map(d => ({ id: d.id, ...d.data() }));
            let apps = appSnap.docs.map(d => ({ id: d.id, ...d.data() }));

            if (deviceFilter) {
                activities = activities.filter(a => a.deviceId === deviceFilter);
                apps = apps.filter(a => a.deviceId === deviceFilter);
            }
            if (typeFilter) {
                activities = activities.filter(a => a.eventType === typeFilter);
            }

            activities.sort((a, b) => (toDateSafe(b.timestamp) || 0) - (toDateSafe(a.timestamp) || 0));
            apps.sort((a, b) => (toDateSafe(b.startedAt) || 0) - (toDateSafe(a.startedAt) || 0));

            const actCountEl = document.getElementById('nexmon-activity-count');
            if (actCountEl) actCountEl.textContent = `${activities.length} registro(s)`;

            const appCountEl = document.getElementById('nexmon-appusage-count');
            if (appCountEl) appCountEl.textContent = `${apps.length} registro(s)`;

            actTbody.innerHTML = activities.length === 0
                ? '<tr><td colspan="4" class="text-center py-4 text-muted">Nenhum evento encontrado para o filtro selecionado.</td></tr>'
                : activities.map(a => {
                    const badgeColor = {
                        'boot': 'bg-info text-dark',
                        'heartbeat': 'bg-success',
                        'online': 'bg-success',
                        'offline': 'bg-secondary',
                        'connection_error': 'bg-danger',
                        'status_change': 'bg-warning text-dark',
                        'enrolled': 'bg-primary'
                    }[a.eventType] || 'bg-secondary';

                    return `
                        <tr>
                            <td class="small">${formatDateTime(a.timestamp)}</td>
                            <td><code class="fw-bold">${a.deviceId || '—'}</code></td>
                            <td><span class="badge ${badgeColor}">${a.eventType || 'evento'}</span></td>
                            <td class="small text-muted"><code>${JSON.stringify(a.metadata || {})}</code></td>
                        </tr>
                    `;
                }).join('');

            appTbody.innerHTML = apps.length === 0
                ? '<tr><td colspan="4" class="text-center py-4 text-muted">Nenhum registro de uso de aplicativo.</td></tr>'
                : apps.map(u => `
                    <tr>
                        <td><code class="fw-bold">${u.deviceId || '—'}</code></td>
                        <td class="fw-semibold"><i class="fas fa-window-maximize text-info me-1"></i>${u.applicationName || '—'}</td>
                        <td class="small text-muted">${formatDateTime(u.startedAt)}</td>
                        <td class="text-end fw-bold">${formatDuration(u.durationSeconds)}</td>
                    </tr>
                `).join('');
        } catch (error) {
            console.error('[NEXMON] Erro ao carregar histórico:', error);
        }
    }

    /**
     * Carrega os registros de Auditoria Administrativa (nexmon_audit)
     */
    async function carregarAuditoriaNexmon() {
        const tbody = document.getElementById('nexmon-audit-tbody');
        if (!tbody) return;

        try {
            const snap = await db.collection('nexmon_audit').limit(80).get();
            const logs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (toDateSafe(b.timestamp) || 0) - (toDateSafe(a.timestamp) || 0));

            if (logs.length === 0) {
                tbody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-muted">Nenhum registro de auditoria encontrado.</td></tr>';
                return;
            }

            tbody.innerHTML = logs.map(l => `
                <tr>
                    <td class="small">${formatDateTime(l.timestamp)}</td>
                    <td>
                        <span class="font-monospace small">${l.administratorUid || '—'}</span>
                        ${l.administratorEmail ? `<div class="text-muted" style="font-size:11px;">${l.administratorEmail}</div>` : ''}
                    </td>
                    <td><span class="badge bg-dark">${l.action || '—'}</span></td>
                    <td><code>${l.deviceId || 'SYSTEM'}</code></td>
                    <td class="small text-muted"><code>${JSON.stringify(l.metadata || {})}</code></td>
                </tr>
            `).join('');
        } catch (error) {
            console.error('[NEXMON] Erro ao carregar auditoria:', error);
        }
    }

    /**
     * Preenche o formulário de configurações com os dados de nexmon_settings/general
     */
    function preencherFormularioConfiguracoes() {
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el && val !== undefined && val !== null) el.value = val;
        };

        setVal('nexmon-cfg-heartbeat', nexmonSettings.heartbeatInterval || 60);
        setVal('nexmon-cfg-offline', nexmonSettings.offlineThreshold || 120);
        setVal('nexmon-cfg-min-version', nexmonSettings.agentMinimumVersion || '1.0.0');
        setVal('nexmon-cfg-retention', nexmonSettings.retentionPeriod || 90);
        setVal('nexmon-cfg-admin-uids', (nexmonSettings.authorizedAdminUids || []).join(', '));

        const apps = nexmonSettings.monitoringPolicy?.monitoredApps || ['chrome', 'msedge', 'EXCEL', 'WINWORD', 'POWERPNT', 'Teorema', 'AcroRd32', 'explorer'];
        setVal('nexmon-cfg-monitored-apps', apps.join(', '));

        const chkApp = document.getElementById('nexmon-cfg-enable-app-monitoring');
        if (chkApp) chkApp.checked = nexmonSettings.monitoringPolicy?.enableAppMonitoring !== false;

        const chkInput = document.getElementById('nexmon-cfg-enable-aggregate-input');
        if (chkInput) chkInput.checked = nexmonSettings.monitoringPolicy?.enableAggregateInput !== false;
    }

    /**
     * Salva as configurações gerais em nexmon_settings/general
     */
    async function salvarConfiguracoesNexmon() {
        try {
            const currentUser = firebase.auth().currentUser;
            const heartbeatInterval = Math.max(15, parseInt(document.getElementById('nexmon-cfg-heartbeat').value || '60', 10));
            const offlineThreshold = Math.max(30, parseInt(document.getElementById('nexmon-cfg-offline').value || '120', 10));
            const agentMinimumVersion = (document.getElementById('nexmon-cfg-min-version').value || '1.0.0').trim();
            const retentionPeriod = Math.max(7, parseInt(document.getElementById('nexmon-cfg-retention').value || '90', 10));

            let authorizedAdminUids = (document.getElementById('nexmon-cfg-admin-uids').value || '')
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);

            // Garante que o próprio admin logado não se tranque para fora acidentalmente
            if (currentUser && authorizedAdminUids.length > 0 && !authorizedAdminUids.includes(currentUser.uid)) {
                authorizedAdminUids.push(currentUser.uid);
            }

            const monitoredApps = (document.getElementById('nexmon-cfg-monitored-apps').value || '')
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);

            const enableAppMonitoring = document.getElementById('nexmon-cfg-enable-app-monitoring').checked;
            const enableAggregateInput = document.getElementById('nexmon-cfg-enable-aggregate-input').checked;

            const newSettings = {
                heartbeatInterval,
                offlineThreshold,
                agentMinimumVersion,
                retentionPeriod,
                authorizedAdminUids,
                monitoringPolicy: {
                    enableAppMonitoring,
                    enableAggregateInput,
                    monitoredApps,
                    prohibitedCaptures: ['keylogging_content', 'passwords', 'messages', 'banking_data', 'audio', 'video', 'screenshots']
                },
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedByUid: currentUser ? currentUser.uid : null
            };

            await db.collection('nexmon_settings').doc('general').set(newSettings, { merge: true });
            nexmonSettings = { ...nexmonSettings, ...newSettings };

            await registrarAuditoriaNexmon('UPDATE_SETTINGS', 'SYSTEM', {
                heartbeatInterval,
                offlineThreshold,
                agentMinimumVersion,
                retentionPeriod
            });

            atualizarDashboardETabelaNexmon(nexmonDevicesCache);
            mostrarMensagem('Configurações do NEXMON salvas com sucesso!', 'success');
        } catch (error) {
            console.error('[NEXMON] Erro ao salvar configurações:', error);
            mostrarMensagem(`Erro ao salvar configurações: ${error.message}`, 'error');
        }
    }

    // Exporta funções para o escopo global do Nexter
    window.inicializarNexmon = inicializarNexmon;
    window.limparNexmon = limparNexmon;
    window.abrirDetalhesEstacaoNexmon = abrirDetalhesEstacaoNexmon;
    window.reemitirCredencialNexmon = reemitirCredencialNexmon;
    window.alternarBloqueioEstacaoNexmon = alternarBloqueioEstacaoNexmon;
    window.removerEstacaoNexmon = removerEstacaoNexmon;
    window.simularHeartbeatEstacaoNexmon = simularHeartbeatEstacaoNexmon;
})();

