// ============================================================================
// ARQUIVO: js/nexmon-keyboard-audit.js
// MÓDULO: NEXMON | Módulo de Auditoria de Atividade de Teclado (LGPD)
// OBJETIVO: Sincronizar, filtrar e exibir exclusivamente as métricas agregadas
//           de atividade de teclado (quantidade de teclas pressionadas,
//           frequência de digitação por minuto, horários de atividade e
//           inatividade, aplicativo corporativo e identificação da estação/
//           usuário), sem registrar senhas, credenciais ou textos digitados.
// ============================================================================

(function () { // Inicia função auto-executável (IIFE) para isolar o escopo do módulo
    'use strict'; // Ativa o modo estrito do JavaScript para prevenir erros silenciosos

    const COLLECTION_KEYBOARD_AUDIT = 'nexmon_keyboard_audit'; // Nome da coleção no Firestore que armazena os registros de auditoria de teclado
    const COLLECTION_DEVICES = 'nexmon_devices'; // Nome da coleção no Firestore que armazena os computadores monitorados
    const COLLECTION_AUDIT_LOG = 'nexmon_audit'; // Nome da coleção de trilha de auditoria administrativa

    let unsubscribeKeyboardAudit = null; // Guarda a referência do listener em tempo real dos registros de teclado
    let unsubscribeKeyboardDevices = null; // Guarda a referência do listener em tempo real dos computadores
    let cachedAuditRecords = []; // Armazena em memória os registros de auditoria de teclado sincronizados do Firestore
    let cachedDevices = []; // Armazena em memória a lista de computadores monitorados

    function parseFirestoreDate(value) { // Declara função que converte Timestamps do Firestore ou strings ISO em objeto Date
        if (!value) return null; // Se o valor for nulo ou indefinido, retorna null
        if (typeof value.toDate === 'function') return value.toDate(); // Se for um Timestamp nativo do Firestore, usa o método toDate()
        if (typeof value.seconds === 'number') return new Date(value.seconds * 1000); // Se possuir propriedade seconds, converte para milissegundos
        const parsed = new Date(value); // Tenta instanciar um objeto Date a partir de string ou número
        return isNaN(parsed.getTime()) ? null : parsed; // Retorna o objeto Date se for válido, ou null se for inválido
    } // Fim da função parseFirestoreDate

    function formatPtBrDateTime(value) { // Declara função para formatar datas e horários no padrão brasileiro (dd/mm/aaaa hh:mm:ss)
        const dateObj = parseFirestoreDate(value); // Converte o valor recebido em objeto Date válido
        if (!dateObj) return '—'; // Retorna traço caso a data não exista
        return dateObj.toLocaleString('pt-BR', { // Formata a data para o idioma português do Brasil
            day: '2-digit', // Dia com 2 dígitos
            month: '2-digit', // Mês com 2 dígitos
            year: 'numeric', // Ano com 4 dígitos
            hour: '2-digit', // Hora com 2 dígitos
            minute: '2-digit', // Minuto com 2 dígitos
            second: '2-digit' // Segundo com 2 dígitos
        }); // Fecha opções do toLocaleString
    } // Fim da função formatPtBrDateTime

    function formatSecondsReadable(secondsValue) { // Declara função que converte segundos em texto legível (ex: 1h 20m 15s)
        const totalSec = Math.max(0, Math.round(Number(secondsValue) || 0)); // Garante um número inteiro maior ou igual a zero
        const hours = Math.floor(totalSec / 3600); // Calcula a quantidade inteira de horas
        const minutes = Math.floor((totalSec % 3600) / 60); // Calcula a quantidade inteira de minutos restantes
        const secs = totalSec % 60; // Calcula os segundos restantes
        if (hours > 0) return `${hours}h ${minutes}m`; // Se houver horas, exibe no formato Xh Ym
        if (minutes > 0) return `${minutes}m ${secs}s`; // Se houver minutos, exibe no formato Ym Zs
        return `${secs}s`; // Caso contrário, exibe apenas os segundos
    } // Fim da função formatSecondsReadable

    function escapeHtmlSafe(rawText) { // Declara função para escapar caracteres especiais HTML e evitar injeção de código (XSS)
        if (rawText === null || rawText === undefined) return ''; // Retorna string vazia se o valor for nulo ou indefinido
        return String(rawText) // Converte o valor para string
            .replace(/&/g, '&amp;') // Substitui o caractere & por entidade HTML segura
            .replace(/</g, '&lt;') // Substitui o caractere < por entidade HTML segura
            .replace(/>/g, '&gt;') // Substitui o caractere > por entidade HTML segura
            .replace(/"/g, '&quot;') // Substitui aspas duplas por entidade HTML segura
            .replace(/'/g, '&#039;'); // Substitui aspas simples por entidade HTML segura
    } // Fim da função escapeHtmlSafe

    function isStationOnline(deviceDoc) { // Declara função que verifica se o computador monitorado está Online ou Offline
        if (!deviceDoc || deviceDoc.status === 'blocked' || deviceDoc.enrollmentStatus === 'revoked') return false; // Se bloqueado ou revogado, não está online
        const lastSeen = parseFirestoreDate(deviceDoc.lastSeen); // Obtém a data/hora do último contato da estação
        if (!lastSeen) return false; // Se nunca enviou contato, retorna falso (Offline)
        const elapsedSeconds = (Date.now() - lastSeen.getTime()) / 1000; // Calcula quantos segundos se passaram desde o último contato
        return elapsedSeconds <= 120; // Considera Online se comunicou nos últimos 120 segundos (2 minutos)
    } // Fim da função isStationOnline

    async function inicializarAuditoriaTecladoNexmon() { // Declara função principal que inicializa o módulo de auditoria de atividade de teclado
        const currentUser = firebase.auth().currentUser; // Obtém o usuário atualmente autenticado no Firebase Auth
        if (!currentUser || !window.currentUserPermissions?.isAdmin) { // Verifica se o usuário está logado e possui perfil de Administrador
            return; // Interrompe a execução caso não seja o administrador autorizado
        } // Fecha validação de permissão administrativa

        configurarEventosFiltrosAuditoriaTeclado(); // Vincula os eventos de clique e alteração nos filtros de computador, funcionário e período
        iniciarSincronizacaoFirestoreAuditoriaTeclado(); // Inicia os listeners em tempo real nas coleções do Cloud Firestore
    } // Fim da função inicializarAuditoriaTecladoNexmon

    function limparAuditoriaTecladoNexmon() { // Declara função que encerra os listeners em tempo real ao sair do módulo
        if (unsubscribeKeyboardAudit) { // Verifica se há listener ativo na coleção nexmon_keyboard_audit
            unsubscribeKeyboardAudit(); // Cancela a assinatura em tempo real do histórico de teclado
            unsubscribeKeyboardAudit = null; // Limpa a variável de referência
        } // Fecha bloco if unsubscribeKeyboardAudit
        if (unsubscribeKeyboardDevices) { // Verifica se há listener ativo na coleção nexmon_devices
            unsubscribeKeyboardDevices(); // Cancela a assinatura em tempo real dos computadores
            unsubscribeKeyboardDevices = null; // Limpa a variável de referência
        } // Fecha bloco if unsubscribeKeyboardDevices
    } // Fim da função limparAuditoriaTecladoNexmon

    function configurarEventosFiltrosAuditoriaTeclado() { // Declara função que configura os botões e filtros da interface de auditoria de teclado
        const filterStation = document.getElementById('nexmon-kb-filter-station'); // Obtém o seletor de filtro por computador
        const filterEmployee = document.getElementById('nexmon-kb-filter-employee'); // Obtém o campo de filtro por funcionário/usuário
        const filterDateStart = document.getElementById('nexmon-kb-filter-start'); // Obtém o campo de data inicial do período
        const filterDateEnd = document.getElementById('nexmon-kb-filter-end'); // Obtém o campo de data final do período
        const btnClearFilters = document.getElementById('nexmon-kb-btn-clear'); // Obtém o botão de limpar filtros
        const btnSimulateCycle = document.getElementById('nexmon-kb-btn-simulate'); // Obtém o botão de simular ciclo de atividade de teclado

        if (filterStation && !filterStation.dataset.bound) { // Verifica se o filtro de computador existe e ainda não recebeu listener
            filterStation.addEventListener('change', renderizarPainelAuditoriaTeclado); // Atualiza a tela sempre que o administrador trocar o computador
            filterStation.dataset.bound = 'true'; // Marca o elemento como configurado
        } // Fecha configuração do filtro de computador

        if (filterEmployee && !filterEmployee.dataset.bound) { // Verifica se o filtro de funcionário existe e ainda não recebeu listener
            filterEmployee.addEventListener('input', renderizarPainelAuditoriaTeclado); // Atualiza a tela conforme o administrador digita ou seleciona o funcionário
            filterEmployee.dataset.bound = 'true'; // Marca o elemento como configurado
        } // Fecha configuração do filtro de funcionário

        if (filterDateStart && !filterDateStart.dataset.bound) { // Verifica se o filtro de data inicial existe e ainda não recebeu listener
            filterDateStart.addEventListener('change', renderizarPainelAuditoriaTeclado); // Atualiza a tela ao alterar a data inicial
            filterDateStart.dataset.bound = 'true'; // Marca o elemento como configurado
        } // Fecha configuração do filtro de data inicial

        if (filterDateEnd && !filterDateEnd.dataset.bound) { // Verifica se o filtro de data final existe e ainda não recebeu listener
            filterDateEnd.addEventListener('change', renderizarPainelAuditoriaTeclado); // Atualiza a tela ao alterar a data final
            filterDateEnd.dataset.bound = 'true'; // Marca o elemento como configurado
        } // Fecha configuração do filtro de data final

        if (btnClearFilters && !btnClearFilters.dataset.bound) { // Verifica se o botão de limpar filtros existe e ainda não recebeu listener
            btnClearFilters.addEventListener('click', () => { // Define ação ao clicar em Limpar Filtros
                if (filterStation) filterStation.value = ''; // Restaura o filtro de computador para Todos
                if (filterEmployee) filterEmployee.value = ''; // Limpa o filtro de funcionário
                if (filterDateStart) filterDateStart.value = ''; // Limpa a data inicial
                if (filterDateEnd) filterDateEnd.value = ''; // Limpa a data final
                renderizarPainelAuditoriaTeclado(); // Re-renderiza os indicadores e tabelas sem filtros restritivos
            }); // Fecha handler do botão Limpar
            btnClearFilters.dataset.bound = 'true'; // Marca o botão como configurado
        } // Fecha configuração do botão Limpar Filtros

        if (btnSimulateCycle && !btnSimulateCycle.dataset.bound) { // Verifica se o botão de simulação estatística existe
            btnSimulateCycle.addEventListener('click', registrarCicloDemonstracaoAuditoriaTeclado); // Executa gravação de ciclo estatístico de teste no Firestore
            btnSimulateCycle.dataset.bound = 'true'; // Marca o botão como configurado
        } // Fecha configuração do botão de simulação
    } // Fim da função configurarEventosFiltrosAuditoriaTeclado

    function iniciarSincronizacaoFirestoreAuditoriaTeclado() { // Declara função que sincroniza os dados com o Cloud Firestore em tempo real
        if (!window.db) return; // Garante que a instância do Firestore está inicializada

        limparAuditoriaTecladoNexmon(); // Cancela assinaturas anteriores caso existam

        unsubscribeKeyboardDevices = window.db.collection(COLLECTION_DEVICES) // Conecta à coleção de computadores monitorados
            .onSnapshot(snapshot => { // Escuta atualizações em tempo real dos documentos de estações
                cachedDevices = snapshot.docs.map(doc => Object.assign({ id: doc.id }, doc.data())); // Atualiza o cache de computadores
                cachedDevices.sort((a, b) => String(a.deviceId || a.id).localeCompare(String(b.deviceId || b.id))); // Ordena por identificador único
                atualizarOpcoesFiltroComputador(); // Atualiza o seletor <select> de computadores disponíveis
                renderizarPainelAuditoriaTeclado(); // Atualiza a tabela de computadores e indicadores
            }, err => { // Trata erros de leitura no Firestore
                console.error('[NEXMON Teclado] Erro ao sincronizar estações:', err); // Registra o erro no console técnico
            }); // Fecha onSnapshot de nexmon_devices

        unsubscribeKeyboardAudit = window.db.collection(COLLECTION_KEYBOARD_AUDIT) // Conecta à coleção de auditoria de atividade de teclado
            .orderBy('timestamp', 'desc') // Ordena do registro mais recente para o mais antigo
            .limit(250) // Limita aos 250 ciclos mais recentes para alta performance
            .onSnapshot(snapshot => { // Escuta novos ciclos enviados pelos agentes Windows em tempo real
                cachedAuditRecords = snapshot.docs.map(doc => Object.assign({ id: doc.id }, doc.data())); // Atualiza o cache de registros de teclado
                renderizarPainelAuditoriaTeclado(); // Atualiza imediatamente os indicadores de produtividade e o histórico
            }, err => { // Trata eventuais erros de leitura da coleção
                console.error('[NEXMON Teclado] Erro ao sincronizar auditoria de teclado:', err); // Registra o erro no console técnico
            }); // Fecha onSnapshot de nexmon_keyboard_audit
    } // Fim da função iniciarSincronizacaoFirestoreAuditoriaTeclado

    function atualizarOpcoesFiltroComputador() { // Declara função que popula o dropdown de filtro por computador
        const selectEl = document.getElementById('nexmon-kb-filter-station'); // Obtém o elemento <select> de computadores
        if (!selectEl) return; // Se o elemento não estiver no DOM, retorna

        const selectedValue = selectEl.value; // Preserva a seleção atual do administrador
        let optionsHtml = '<option value="">Todos os Computadores Monitorados</option>'; // Opção padrão para exibir todas as estações

        cachedDevices.forEach(dev => { // Percorre cada computador monitorado
            const id = dev.deviceId || dev.id; // Obtém o ID único da estação
            const host = dev.hostname || 'Sem Hostname'; // Obtém o nome do computador
            const selectedAttr = id === selectedValue ? 'selected' : ''; // Mantém selecionado se coincidir com o valor anterior
            optionsHtml += `<option value="${escapeHtmlSafe(id)}" ${selectedAttr}>${escapeHtmlSafe(id)} — ${escapeHtmlSafe(host)}</option>`; // Monta a tag <option>
        }); // Fecha forEach de computadores

        selectEl.innerHTML = optionsHtml; // Insere as opções no elemento <select>
    } // Fim da função atualizarOpcoesFiltroComputador

    function obterRegistrosFiltrados() { // Declara função que aplica os filtros de Computador, Funcionário e Período sobre os registros
        const stationFilter = (document.getElementById('nexmon-kb-filter-station')?.value || '').trim(); // Lê o filtro de computador selecionado
        const employeeFilter = (document.getElementById('nexmon-kb-filter-employee')?.value || '').toLowerCase().trim(); // Lê o filtro de funcionário em minúsculas
        const startFilterStr = document.getElementById('nexmon-kb-filter-start')?.value || ''; // Lê a data inicial informada
        const endFilterStr = document.getElementById('nexmon-kb-filter-end')?.value || ''; // Lê a data final informada

        const startDate = startFilterStr ? new Date(startFilterStr + 'T00:00:00') : null; // Converte a data inicial para o início do dia (00:00:00)
        const endDate = endFilterStr ? new Date(endFilterStr + 'T23:59:59.999') : null; // Converte a data final para o final do dia (23:59:59)

        return cachedAuditRecords.filter(rec => { // Filtra a lista de registros de auditoria de teclado
            if (stationFilter && rec.deviceId !== stationFilter) return false; // Descarta se não pertencer ao computador filtrado

            if (employeeFilter) { // Se houver filtro por nome/login do funcionário
                const userField = String(rec.windowsUser || '').toLowerCase(); // Obtém o usuário Windows do registro em minúsculas
                if (!userField.includes(employeeFilter)) return false; // Descarta se não contiver o termo pesquisado
            } // Fecha filtro por funcionário

            const recDate = parseFirestoreDate(rec.timestamp || rec.periodEnd); // Obtém a data/hora do registro
            if (startDate && (!recDate || recDate < startDate)) return false; // Descarta se for anterior à data inicial do período
            if (endDate && (!recDate || recDate > endDate)) return false; // Descarta se for posterior à data final do período

            return true; // Mantém o registro que atendeu a todos os critérios de filtro
        }); // Fecha filter
    } // Fim da função obterRegistrosFiltrados

    function renderizarPainelAuditoriaTeclado() { // Declara função que atualiza os KPIs de produtividade, a relação de estações e o histórico
        const filteredRecords = obterRegistrosFiltrados(); // Obtém os registros de auditoria já filtrados por computador, funcionário e período

        let totalKeyPresses = 0; // Acumulador do total de teclas/pulsos pressionados no período filtrado
        let sumFrequencies = 0; // Soma das frequências de digitação para cálculo da média
        let totalActiveSec = 0; // Acumulador do tempo total em atividade (segundos)
        let totalIdleSec = 0; // Acumulador do tempo total em inatividade (segundos)
        const appCounter = {}; // Objeto para contabilizar qual aplicativo corporativo teve maior atividade de digitação

        filteredRecords.forEach(rec => { // Percorre cada registro filtrado para consolidar os indicadores de produtividade
            const keys = Math.max(0, Number(rec.keyPressCount) || 0); // Obtém a quantidade numérica de teclas pressionadas no registro
            const freq = Math.max(0, Number(rec.typingFrequencyPerMin) || 0); // Obtém a frequência de digitação (teclas/minuto)
            const act = Math.max(0, Number(rec.activeSeconds) || 0); // Obtém os segundos de atividade do ciclo
            const idl = Math.max(0, Number(rec.idleSeconds) || 0); // Obtém os segundos de inatividade do ciclo
            const appName = rec.corporateApp || 'Desktop'; // Obtém o nome do aplicativo corporativo utilizado

            totalKeyPresses += keys; // Soma ao total de teclas pressionadas
            sumFrequencies += freq; // Soma à frequência acumulada
            totalActiveSec += act; // Soma ao tempo total ativo
            totalIdleSec += idl; // Soma ao tempo total inativo
            appCounter[appName] = (appCounter[appName] || 0) + keys; // Soma as teclas pressionadas por aplicativo corporativo
        }); // Fecha forEach dos registros filtrados

        const avgFrequencyKpm = filteredRecords.length > 0 // Verifica se existem registros para calcular a média
            ? (sumFrequencies / filteredRecords.length).toFixed(1) // Calcula a frequência média de digitação por minuto com 1 casa decimal
            : '0.0'; // Caso não haja registros, exibe 0.0

        const totalMonitoredTime = totalActiveSec + totalIdleSec; // Soma o tempo ativo e inativo para calcular o índice percentual de atividade
        const productivityRatio = totalMonitoredTime > 0 // Verifica se há tempo monitorado maior que zero
            ? Math.round((totalActiveSec / totalMonitoredTime) * 100) // Calcula a porcentagem de tempo ativo em relação ao tempo total
            : 0; // Caso contrário, define 0%

        let topCorporateApp = 'Nenhum'; // Variável para armazenar o aplicativo corporativo mais utilizado
        let topAppKeys = 0; // Contador de teclas do aplicativo mais utilizado
        Object.entries(appCounter).forEach(([app, count]) => { // Percorre o mapa de aplicativos corporativos
            if (count > topAppKeys) { // Se este aplicativo teve mais atividade que o anterior
                topAppKeys = count; // Atualiza o maior volume
                topCorporateApp = app; // Define como aplicativo corporativo principal do período
            } // Fecha if
        }); // Fecha forEach de aplicativos

        const setElementText = (id, text) => { // Função auxiliar interna para atualizar texto de um elemento DOM pelo ID
            const el = document.getElementById(id); // Busca o elemento no DOM
            if (el) el.textContent = text; // Atualiza o conteúdo textual se o elemento existir
        }; // Fecha função setElementText

        setElementText('nexmon-kb-kpi-total-keys', totalKeyPresses.toLocaleString('pt-BR')); // Exibe o total de teclas pressionadas formatado
        setElementText('nexmon-kb-kpi-avg-freq', `${avgFrequencyKpm} teclas/min`); // Exibe a frequência média de digitação por minuto
        setElementText('nexmon-kb-kpi-active-time', formatSecondsReadable(totalActiveSec)); // Exibe o tempo total em atividade
        setElementText('nexmon-kb-kpi-idle-time', `Inativo: ${formatSecondsReadable(totalIdleSec)} (${productivityRatio}% ativo)`); // Exibe o tempo inativo e a taxa de produtividade
        setElementText('nexmon-kb-kpi-top-app', topCorporateApp); // Exibe o aplicativo corporativo mais utilizado em digitação
        setElementText('nexmon-kb-records-count', `${filteredRecords.length} registro(s)`); // Exibe a contagem de ciclos encontrados no filtro

        renderizarRelacaoComputadoresTeclado(); // Atualiza a tabela com a relação de computadores monitorados e status online/offline
        renderizarHistoricoAtividadeTeclado(filteredRecords); // Atualiza a tabela de histórico detalhado de atividade de teclado
    } // Fim da função renderizarPainelAuditoriaTeclado

    function renderizarRelacaoComputadoresTeclado() { // Declara função que renderiza a relação de computadores monitorados (Seção 4 da O.D.)
        const tbody = document.getElementById('nexmon-kb-stations-tbody'); // Obtém o corpo da tabela de estações na aba de Auditoria de Teclado
        if (!tbody) return; // Se a tabela não estiver presente no DOM, encerra

        const stationFilter = (document.getElementById('nexmon-kb-filter-station')?.value || '').trim(); // Lê o filtro de computador
        const employeeFilter = (document.getElementById('nexmon-kb-filter-employee')?.value || '').toLowerCase().trim(); // Lê o filtro de funcionário

        const stationsToShow = cachedDevices.filter(dev => { // Filtra a relação de computadores conforme os filtros ativos
            const id = dev.deviceId || dev.id; // Identificador único da estação
            if (stationFilter && id !== stationFilter) return false; // Filtra por computador específico se selecionado
            if (employeeFilter && !String(dev.windowsUser || '').toLowerCase().includes(employeeFilter)) return false; // Filtra por funcionário conectado
            return true; // Mantém a estação na listagem
        }); // Fecha filter de estações

        if (stationsToShow.length === 0) { // Verifica se nenhuma estação correspondeu ao filtro
            tbody.innerHTML = '<tr><td colspan="7" class="text-center py-3 text-muted">Nenhum computador monitorado encontrado para o filtro selecionado.</td></tr>'; // Exibe mensagem amigável
            return; // Encerra a função
        } // Fecha verificação de lista vazia

        tbody.innerHTML = stationsToShow.map(dev => { // Mapeia cada estação monitorada para uma linha HTML da tabela
            const id = dev.deviceId || dev.id; // Identificador único do computador
            const online = isStationOnline(dev); // Calcula em tempo real se a estação está Online ou Offline
            const statusBadge = online // Seleciona o badge visual conforme o status online/offline
                ? '<span class="badge bg-success"><i class="fas fa-circle fa-xs me-1"></i>Online</span>' // Badge verde para estação Online
                : '<span class="badge bg-secondary"><i class="fas fa-power-off fa-xs me-1"></i>Offline</span>'; // Badge cinza para estação Offline
            const totalKeys = Number(dev.keystrokesCount) || 0; // Quantidade acumulada de teclas pressionadas na estação
            const freqKpm = Number(dev.typingFrequencyPerMin) || 0; // Última frequência de digitação reportada pela estação

            return `
                <tr>
                    <td><code class="fw-bold text-primary">${escapeHtmlSafe(id)}</code></td>
                    <td class="fw-semibold">${escapeHtmlSafe(dev.hostname || '—')}</td>
                    <td><i class="fas fa-user text-secondary me-1"></i>${escapeHtmlSafe(dev.windowsUser || '—')}</td>
                    <td>${statusBadge}</td>
                    <td><span class="badge bg-info text-dark">${escapeHtmlSafe(dev.currentApp || 'Desktop')}</span></td>
                    <td class="text-end fw-bold text-primary">${totalKeys.toLocaleString('pt-BR')}</td>
                    <td class="text-end"><span class="badge bg-light text-dark border">${freqKpm.toFixed(1)} KPM</span></td>
                </tr>
            `; // Retorna o HTML da linha da estação
        }).join(''); // Junta todas as linhas e atualiza o tbody
    } // Fim da função renderizarRelacaoComputadoresTeclado

    function renderizarHistoricoAtividadeTeclado(records) { // Declara função que renderiza o histórico detalhado de auditoria de teclado
        const tbody = document.getElementById('nexmon-kb-history-tbody'); // Obtém o elemento tbody da tabela de histórico
        if (!tbody) return; // Retorna caso o elemento não exista no DOM

        if (records.length === 0) { // Verifica se não há registros para exibir
            tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-muted">Nenhum registro de auditoria de atividade de teclado encontrado no período. Clique em <strong>"Simular Ciclo de Digitação (Teste)"</strong> ou aguarde a sincronização do Agente Windows.</td></tr>'; // Exibe orientação clara
            return; // Encerra a renderização
        } // Fecha verificação de lista vazia

        tbody.innerHTML = records.map(rec => { // Mapeia cada ciclo de auditoria para uma linha da tabela
            const keys = Math.max(0, Number(rec.keyPressCount) || 0); // Quantidade de teclas pressionadas no ciclo
            const freq = Math.max(0, Number(rec.typingFrequencyPerMin) || 0); // Frequência de digitação por minuto no ciclo
            const activeStr = formatSecondsReadable(rec.activeSeconds); // Tempo de atividade formatado
            const idleStr = formatSecondsReadable(rec.idleSeconds); // Tempo de inatividade formatado
            const startStr = formatPtBrDateTime(rec.periodStart); // Horário inicial do ciclo formatado
            const endStr = formatPtBrDateTime(rec.periodEnd || rec.timestamp); // Horário final do ciclo formatado

            return `
                <tr>
                    <td class="small">
                        <div><strong>Início:</strong> ${startStr}</div>
                        <div><strong>Fim:</strong> ${endStr}</div>
                    </td>
                    <td>
                        <code class="fw-bold text-primary">${escapeHtmlSafe(rec.deviceId)}</code>
                        <div class="small text-muted">${escapeHtmlSafe(rec.hostname || '')}</div>
                    </td>
                    <td class="fw-semibold">
                        <i class="fas fa-id-badge text-secondary me-1"></i>${escapeHtmlSafe(rec.windowsUser || '—')}
                    </td>
                    <td>
                        <span class="badge bg-info text-dark"><i class="fas fa-window-maximize me-1"></i>${escapeHtmlSafe(rec.corporateApp || 'Desktop')}</span>
                    </td>
                    <td class="text-end fw-bold text-primary fs-6">
                        ${keys.toLocaleString('pt-BR')}
                    </td>
                    <td class="text-end">
                        <span class="badge bg-primary-subtle text-primary border border-primary-subtle">${freq.toFixed(1)} teclas/min</span>
                    </td>
                    <td class="small">
                        <span class="text-success fw-semibold"><i class="fas fa-play-circle me-1"></i>Ativo: ${activeStr}</span><br>
                        <span class="text-muted"><i class="fas fa-pause-circle me-1"></i>Inativo: ${idleStr}</span>
                    </td>
                </tr>
            `; // Retorna o bloco HTML da linha do histórico
        }).join(''); // Atualiza o conteúdo do tbody
    } // Fim da função renderizarHistoricoAtividadeTeclado

    async function registrarCicloDemonstracaoAuditoriaTeclado() { // Declara função que permite ao Administrador homologar/testar a gravação e leitura de um ciclo de atividade
        const currentUser = firebase.auth().currentUser; // Obtém o administrador autenticado
        if (!currentUser || !window.currentUserPermissions?.isAdmin) { // Valida permissão de administrador
            window.mostrarMensagem('Apenas o Administrador Autorizado pode executar esta ação.', 'error'); // Exibe erro caso não autorizado
            return; // Interrompe execução
        } // Fecha validação

        const targetDeviceId = document.getElementById('nexmon-kb-filter-station')?.value || (cachedDevices[0]?.deviceId || 'ESTACAO-01'); // Seleciona a estação filtrada ou a ESTACAO-01
        const devDoc = cachedDevices.find(d => (d.deviceId || d.id) === targetDeviceId) || { // Busca os dados da estação no cache ou define padrão
            deviceId: targetDeviceId, // Identificador padrão
            hostname: 'CRIVAL-' + targetDeviceId, // Hostname padrão
            windowsUser: 'CORP\\colaborador.rh', // Funcionário padrão
            keystrokesCount: 0 // Contador inicial
        }; // Fecha objeto devDoc

        const now = new Date(); // Instante atual (fim do ciclo de 1 minuto)
        const oneMinAgo = new Date(now.getTime() - 60000); // Instante 1 minuto atrás (início do ciclo)
        const simulatedKeys = Math.floor(110 + Math.random() * 140); // Gera quantidade estatística agregada (entre 110 e 250 teclas no minuto)
        const simulatedActiveSec = 52; // Define 52 segundos de atividade no minuto
        const simulatedIdleSec = 8; // Define 8 segundos de inatividade no minuto
        const appsCorporativos = ['EXCEL.EXE', 'Teorema.exe', 'WINWORD.EXE', 'chrome.exe']; // Lista de aplicativos corporativos típicos
        const chosenApp = appsCorporativos[Math.floor(Math.random() * appsCorporativos.length)]; // Seleciona um aplicativo corporativo para o ciclo

        try { // Inicia gravação no Cloud Firestore
            await window.db.collection(COLLECTION_KEYBOARD_AUDIT).add({ // Adiciona novo documento na coleção nexmon_keyboard_audit
                deviceId: targetDeviceId, // Grava o ID único da estação
                hostname: devDoc.hostname || ('CRIVAL-' + targetDeviceId), // Grava o nome do computador
                windowsUser: devDoc.windowsUser && devDoc.windowsUser !== 'Aguardando agente...' ? devDoc.windowsUser : 'CORP\\colaborador.rh', // Grava o funcionário autorizado
                corporateApp: chosenApp, // Grava o aplicativo corporativo utilizado
                keyPressCount: simulatedKeys, // Grava apenas a quantidade numérica de teclas pressionadas (sem conteúdo/senhas)
                typingFrequencyPerMin: simulatedKeys, // Grava a frequência de digitação por minuto
                activeSeconds: simulatedActiveSec, // Grava o tempo ativo em segundos
                idleSeconds: simulatedIdleSec, // Grava o tempo inativo em segundos
                periodStart: oneMinAgo.toISOString(), // Grava o horário de início da janela
                periodEnd: now.toISOString(), // Grava o horário de término da janela
                timestamp: firebase.firestore.FieldValue.serverTimestamp() // Grava o timestamp oficial do servidor Firebase
            }); // Fecha add em nexmon_keyboard_audit

            const newTotalKeys = (Number(devDoc.keystrokesCount) || 0) + simulatedKeys; // Soma as teclas ao acumulador geral da estação
            await window.db.collection(COLLECTION_DEVICES).doc(targetDeviceId).set({ // Atualiza o resumo da estação em nexmon_devices
                deviceId: targetDeviceId, // Identificador único da estação
                hostname: devDoc.hostname || ('CRIVAL-' + targetDeviceId), // Nome do computador
                windowsUser: devDoc.windowsUser && devDoc.windowsUser !== 'Aguardando agente...' ? devDoc.windowsUser : 'CORP\\colaborador.rh', // Usuário Windows
                status: 'online', // Marca a estação como Online
                lastSeen: firebase.firestore.FieldValue.serverTimestamp(), // Atualiza último contato
                currentApp: chosenApp, // Atualiza aplicativo em foco
                keystrokesCount: newTotalKeys, // Atualiza totalizador de teclas pressionadas
                typingFrequencyPerMin: simulatedKeys // Atualiza frequência de digitação (KPM)
            }, { merge: true }); // Usa merge para preservar os demais campos do cadastro da estação

            await window.db.collection(COLLECTION_AUDIT_LOG).add({ // Registra a simulação na trilha de auditoria administrativa
                administratorUid: currentUser.uid, // UID do administrador responsável
                administratorEmail: currentUser.email || '', // E-mail do administrador
                action: 'SIMULATE_KEYBOARD_AUDIT_CYCLE', // Nome da ação auditada
                deviceId: targetDeviceId, // Estação alvo
                timestamp: firebase.firestore.FieldValue.serverTimestamp(), // Carimbo de tempo
                metadata: { keyPressCount: simulatedKeys, corporateApp: chosenApp } // Metadados agregados
            }); // Fecha add em nexmon_audit

            window.mostrarMensagem(`Ciclo de auditoria de teclado registrado para ${targetDeviceId} (${simulatedKeys} teclas agregadas, sem captura de conteúdo).`, 'success'); // Notifica sucesso na tela
        } catch (err) { // Captura eventuais erros de permissão ou rede
            console.error('[NEXMON Teclado] Erro ao registrar ciclo:', err); // Exibe erro técnico no console
            window.mostrarMensagem('Erro ao registrar ciclo de auditoria: ' + err.message, 'error'); // Exibe alerta ao administrador
        } // Fecha bloco try/catch
    } // Fim da função registrarCicloDemonstracaoAuditoriaTeclado

    window.NexmonKeyboardAudit = { // Exporta a API pública do módulo de auditoria de teclado para o objeto global window
        inicializar: inicializarAuditoriaTecladoNexmon, // Expõe função de inicialização
        limpar: limparAuditoriaTecladoNexmon, // Expõe função de limpeza de listeners
        renderizar: renderizarPainelAuditoriaTeclado, // Expõe função de atualização visual
        simularCiclo: registrarCicloDemonstracaoAuditoriaTeclado // Expõe função de simulação/homologação
    }; // Fecha exportação global
})(); // Fim da IIFE do módulo nexmon-keyboard-audit.js

