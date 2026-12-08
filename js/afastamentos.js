// Afastamentos - listagem e criação básica
let __afastamentos_cache = [];

// Helper function for Firestore timestamp - provides compatibility if not defined elsewhere
window.timestamp = function() {
    if (typeof firebase !== 'undefined' && firebase.firestore) {
        return firebase.firestore.Timestamp ? firebase.firestore.Timestamp.now() : new Date();
    }
    return new Date();
};

async function carregarAfastamentos() {
    try {
        const gridContainer = document.getElementById('afastamentos-grid-container');
        await carregarAlertasPericia(); // Carrega o dashboard de alertas de perícia
        await carregarAlertasRetorno(); // Carrega o dashboard de alertas de retorno
        await carregarDashboardAfastados(); // Carrega a lista de colaboradores afastados

        if (!gridContainer) return;

        gridContainer.innerHTML = '<div class="col-12 text-center py-5"><i class="fas fa-spinner fa-spin fa-2x text-primary mb-3"></i><p class="text-muted">Carregando afastamentos...</p></div>';

        const snap = await db.collection('afastamentos').orderBy('data_inicio', 'desc').get();
        __afastamentos_cache = snap.docs.map(d => ({ id: d.id, ...d.data() }));

        if (__afastamentos_cache.length === 0) {
            gridContainer.innerHTML = '<div class="col-12 text-center text-muted py-4">Nenhum afastamento cadastrado</div>';
            return;
        }

        const empresasSnapshot = await db.collection('empresas').get();
        const empMap = new Map(empresasSnapshot.docs.map(doc => [doc.id, doc.data().nome]));
        
        window.empMapAfastamentosCache = empMap; // Cache para o filtro

        renderizarGridAfastamentos(__afastamentos_cache, empMap);
    } catch (e) {
        console.error('Erro ao carregar afastamentos:', e);
        mostrarMensagem('Erro ao carregar afastamentos', 'error');
    }
}

function filtrarAfastamentosGrid() {
    const termoBusca = (document.getElementById('filtro-busca-afastamento')?.value || '').toLowerCase();
    const status = document.getElementById('filtro-status-afastamento')?.value || 'Todos';
    
    let filtrados = __afastamentos_cache;
    
    if (status !== 'Todos') {
        filtrados = filtrados.filter(a => a.status === status);
    }
    
    if (termoBusca) {
        filtrados = filtrados.filter(a => 
            (a.colaborador_nome || '').toLowerCase().includes(termoBusca) ||
            (a.tipo_afastamento || '').toLowerCase().includes(termoBusca)
        );
    }
    
    renderizarGridAfastamentos(filtrados, window.empMapAfastamentosCache || new Map());
}

function renderizarGridAfastamentos(lista, empMap) {
    const gridContainer = document.getElementById('afastamentos-grid-container');
    if (!gridContainer) return;

    if (lista.length === 0) {
        gridContainer.innerHTML = '<div class="col-12 text-center text-muted py-4">Nenhum afastamento encontrado com os filtros atuais.</div>';
        return;
    }

    gridContainer.innerHTML = '';
    lista.forEach(a => {
        const inicio = a.data_inicio?.toDate ? a.data_inicio.toDate() : a.data_inicio;
        const fim = a.data_termino_prevista?.toDate ? a.data_termino_prevista.toDate() : a.data_termino_prevista;
        
        let statusColor = 'secondary';
        let statusIcon = 'fa-info-circle';
        
        if (a.status === 'Ativo' || a.status === 'Efetivado') {
            statusColor = 'danger';
            statusIcon = 'fa-procedures';
            a.status = 'Ativo'; // normaliza para display
        } else if (a.status === 'Retornou' || a.status === 'Concluído') {
            statusColor = 'success';
            statusIcon = 'fa-check-circle';
        } else if (a.status === 'Pendente') {
            statusColor = 'warning text-dark';
            statusIcon = 'fa-clock';
        } else if (a.status === 'Declinado') {
            statusColor = 'secondary';
            statusIcon = 'fa-times-circle';
        }

        const dias = calcularDiferencaDias(a.data_inicio, a.data_termino_prevista);

        let acoesHTML = `
            <button class="btn btn-sm btn-outline-primary" onclick="editarAfastamento('${a.id}')" title="Editar"><i class="fas fa-edit"></i></button>
            <button class="btn btn-sm btn-outline-danger" onclick="excluirAfastamento('${a.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
        `;

        if (a.requerINSS && a.inssStatus === 'Pendente') {
            acoesHTML = `
                <button class="btn btn-sm btn-warning" onclick="abrirModalEncaminhamentoINSS('${a.id}')" title="Encaminhar INSS"><i class="fas fa-exclamation-triangle"></i> INSS</button>
                <button class="btn btn-sm btn-outline-primary" onclick="editarAfastamento('${a.id}')"><i class="fas fa-edit"></i></button>
                <button class="btn btn-sm btn-outline-danger" onclick="excluirAfastamento('${a.id}')"><i class="fas fa-trash"></i></button>
            `;
        }

        const empresaNome = empMap.get(a.empresaId) || '-';

        const card = `
            <div class="col-12 col-md-6 col-lg-4">
                <div class="card h-100 shadow-sm border-0 border-top border-${statusColor} border-3">
                    <div class="card-body position-relative">
                        <span class="badge bg-${statusColor} position-absolute top-0 end-0 m-3 rounded-pill">
                            <i class="fas ${statusIcon} me-1"></i> ${a.status}
                        </span>
                        
                        <h5 class="card-title text-truncate pe-5 mb-1" title="${a.colaborador_nome || '-'}">
                            <strong>${a.colaborador_nome || '-'}</strong>
                        </h5>
                        <p class="text-muted small mb-3">
                            <i class="fas fa-building me-1"></i> ${empresaNome} / ${a.setor || '-'}
                        </p>
                        
                        <div class="d-flex justify-content-between mb-2 small">
                            <span><i class="fas fa-calendar-alt text-primary me-1"></i> <strong>Início:</strong></span>
                            <span>${formatarData(inicio)}</span>
                        </div>
                        
                        <div class="d-flex justify-content-between mb-2 small">
                            <span><i class="fas fa-clock text-warning me-1"></i> <strong>Dias:</strong></span>
                            <span>${dias}</span>
                        </div>
                        
                        <div class="d-flex justify-content-between mb-3 small">
                            <span><i class="fas fa-notes-medical text-danger me-1"></i> <strong>Motivo:</strong></span>
                            <span class="text-truncate text-end" style="max-width: 150px;" title="${a.tipo_afastamento || '-'}">${a.tipo_afastamento || '-'}</span>
                        </div>
                    </div>
                    <div class="card-footer bg-white border-top-0 d-flex flex-column gap-2 pb-3">
                        ${a.status === 'Pendente' ? `
                            <div class="d-flex gap-2 w-100">
                                <button class="btn btn-sm btn-success flex-grow-1" onclick="abrirModalEfetivarAfastamento('${a.id}')"><i class="fas fa-check me-1"></i> Efetivar</button>
                                <button class="btn btn-sm btn-secondary flex-grow-1" onclick="declinarAfastamento('${a.id}')"><i class="fas fa-times me-1"></i> Declinar</button>
                            </div>
                        ` : ''}
                        <div class="d-flex justify-content-between w-100">
                            <button class="btn btn-sm btn-outline-info flex-grow-1 me-2" onclick="verDetalhesAfastamento('${a.id}')"><i class="fas fa-eye me-1"></i> Detalhes</button>
                            ${a.status === 'Ativo' && !a.requerINSS ? `<button class="btn btn-sm btn-outline-success me-2" onclick="darBaixaAfastamento('${a.id}')" title="Dar Baixa"><i class="fas fa-check"></i></button>` : ''}
                            <div class="btn-group">
                                ${acoesHTML}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        gridContainer.innerHTML += card;
    });
}

/**
 * Carrega e exibe alertas para afastamentos que terminam nos próximos 5 dias.
 * Cria dinamicamente o card de alertas se ele não existir.
 * Usa filtro client-side para evitar necessidade de índice composto no Firestore.
 */
async function carregarAlertasRetorno() {
    const tbody = document.getElementById('afastamentos-container');
    if (!tbody) {
        console.warn("Tabela de afastamentos não encontrada. Não é possível adicionar alertas de retorno.");
        return;
    }

    // Tenta encontrar o card da tabela, se não encontrar, usa o container da tabela como referência.
    // Tenta encontrar o card da tabela, se não encontrar, usa o container da tabela como referência.
    const insertionReference = document.getElementById('retornos-proximos-container')?.closest('.card');

    if (!insertionReference) {
        console.warn("Ponto de inserção para alertas de retorno não encontrado.");
        return;
    }

    let alertCard = document.getElementById('card-alertas-retorno');
    if (!alertCard) {
        alertCard = document.createElement('div');
        alertCard.id = 'card-alertas-retorno';
        alertCard.className = 'card mb-4 shadow-sm';
        alertCard.innerHTML = `
            <div class="card-header bg-info text-white">
                <h5 class="card-title mb-0"><i class="fas fa-calendar-check me-2"></i>Alertas de Retorno de Afastamento</h5>
            </div>
            <div id="retornos-proximos-container" class="list-group list-group-flush">
                <p class="text-muted m-2">Nenhum alerta de retorno nos próximos 5 dias.</p>
            </div>
        `;
        insertionReference.parentNode.insertBefore(alertCard, insertionReference);
    }

    const container = document.getElementById('retornos-proximos-container');
    container.innerHTML = '<p class="text-muted m-2"><i class="fas fa-spinner fa-spin"></i> Carregando alertas de retorno...</p>';

    try {
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        const dataLimite = new Date();
        dataLimite.setDate(hoje.getDate() + 5);

        // Usa filtro client-side para evitar necessidade de índice composto
        const snap = await db.collection('afastamentos')
            .where('status', '==', 'Ativo')
            .get();

        // Filtra os resultados no lado do cliente
        const alertas = [];
        snap.forEach(doc => {
            const afastamento = doc.data();
            if (!afastamento.data_termino_prevista) return;
            
            const dataRetorno = afastamento.data_termino_prevista.toDate ? afastamento.data_termino_prevista.toDate() : new Date(afastamento.data_termino_prevista);
            
            // Verifica se está no range de 5 dias
            if (dataRetorno >= hoje && dataRetorno <= dataLimite) {
                const diffTime = dataRetorno.getTime() - hoje.getTime();
                const diasRestantes = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                alertas.push({ 
                    nome: afastamento.colaborador_nome, 
                    dataRetorno, 
                    diasRestantes, 
                    tipo: afastamento.tipo_afastamento 
                });
            }
        });

        // Ordena por data
        alertas.sort((a, b) => a.dataRetorno - b.dataRetorno);

        if (alertas.length === 0) {
            container.innerHTML = '<p class="text-muted m-2">Nenhum alerta de retorno nos próximos 5 dias.</p>';
            return;
        }

        container.innerHTML = alertas.map(alerta => {
            const badgeClass = alerta.diasRestantes <= 2 ? 'bg-danger' : alerta.diasRestantes <= 3 ? 'bg-warning text-dark' : 'bg-info';
            const diasTexto = alerta.diasRestantes === 0 ? 'Retorna hoje' : alerta.diasRestantes === 1 ? 'Retorna amanhã' : `Retorna em ${alerta.diasRestantes} dias`;
            return `<div class="list-group-item d-flex justify-content-between align-items-center"><div><strong>${alerta.nome}</strong><br><small class="text-muted">Término: ${alerta.dataRetorno.toLocaleDateString('pt-BR')} (${alerta.tipo})</small></div><span class="badge ${badgeClass} rounded-pill">${diasTexto}</span></div>`;
        }).join('');

    } catch (error) {
        console.error("Erro ao carregar alertas de retorno:", error);
        container.innerHTML = '<p class="text-danger m-2">Erro ao carregar alertas de retorno.</p>';
    }
}

async function carregarDashboardAfastados() {
    const container = document.getElementById('afastados-ativos-container');
    if (!container) return;

    try {
        // Usa >= e <= para emular um startsWith('Afastado')
        const snap = await db.collection('funcionarios')
            .where('condicao', '>=', 'Afastado')
            .where('condicao', '<=', 'Afastado\uf8ff')
            .get();
        
        if (snap.empty) {
            container.innerHTML = '<p class="text-muted small">Nenhum colaborador com status de afastado no momento.</p>';
            return;
        }

        const afastados = snap.docs.map(doc => doc.data());
        // Ordena por nome
        afastados.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

        container.innerHTML = afastados.map(f => `
            <div class="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom border-light">
                <div>
                    <strong>${f.nome}</strong><br>
                    <small class="text-muted"><i class="fas fa-id-card me-1"></i>${f.cpf || 'Sem CPF'}</small>
                </div>
            </div>
        `).join('');

        // Insere a contagem no topo do card se desejar
        const cardHeader = container.previousElementSibling;
        if (cardHeader && !cardHeader.innerHTML.includes('badge')) {
            cardHeader.innerHTML += ` <span class="badge bg-danger rounded-pill ms-2">${afastados.length}</span>`;
        }
    } catch (error) {
        console.error("Erro ao carregar dashboard de afastados:", error);
        container.innerHTML = '<p class="text-danger small">Erro ao carregar colaboradores.</p>';
    }
}

function abrirModalEncaminhamentoINSS(afastamentoId) {
    const modalId = 'inssModal';
    let modalEl = document.getElementById(modalId);

    if (!modalEl) {
        modalEl = document.createElement('div');
        modalEl.id = modalId;
        modalEl.className = 'modal fade';
        modalEl.innerHTML = `
            <div class="modal-dialog">
                <div class="modal-content">
                    <div class="modal-header bg-warning">
                        <h5 class="modal-title"><i class="fas fa-exclamation-triangle"></i> Encaminhamento ao INSS</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <div class="alert alert-warning">Atestado é superior a 15 dias ou o mesmo colaborador tem atestados que somam mais de 15 dias no mesmo período, proceda com o encaminhamento ao INSS!</div>
                        <form id="form-inss">
                            <input type="hidden" id="inss-afastamento-id">
                            <div class="mb-3">
                                <label class="form-label">Data de encaminhamento ao INSS</label>
                                <input type="date" class="form-control" id="inss-data-encaminhamento" required>
                            </div>
                            <div class="mb-3">
                                <label class="form-label">Número do Protocolo</label>
                                <input type="text" class="form-control" id="inss-protocolo" required>
                            </div>
                            <div class="mb-3">
                                <label class="form-label">Data da Perícia</label>
                                <input type="date" class="form-control" id="inss-data-pericia">
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
                        <button type="button" class="btn btn-primary" onclick="salvarEncaminhamentoINSS()">Salvar Encaminhamento</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);
    }

    document.getElementById('form-inss').reset();
    document.getElementById('inss-afastamento-id').value = afastamentoId;
    document.getElementById('inss-data-encaminhamento').valueAsDate = new Date();
    document.getElementById('inss-data-pericia').value = ''; // Limpa a data da perícia

    new bootstrap.Modal(modalEl).show();
}

async function salvarEncaminhamentoINSS() {
    const afastamentoId = document.getElementById('inss-afastamento-id').value;
    const dataEncaminhamento = document.getElementById('inss-data-encaminhamento').value;
    const protocolo = document.getElementById('inss-protocolo').value.trim();
    const dataPericia = document.getElementById('inss-data-pericia').value;

    if (!dataEncaminhamento || !protocolo) {
        mostrarMensagem("Preencha a data de encaminhamento e o número do protocolo.", "warning");
        return;
    }

    try {
        const updateData = {
            inssStatus: 'Encaminhado',
            inssDataEncaminhamento: new Date(dataEncaminhamento.replace(/-/g, '\/')),
            inssProtocolo: protocolo
        };
        if (dataPericia) {
            updateData.inssDataPericia = new Date(dataPericia);
        }

        await db.collection('afastamentos').doc(afastamentoId).update(updateData);

        mostrarMensagem("Encaminhamento ao INSS registrado com sucesso!", "success");
        bootstrap.Modal.getInstance(document.getElementById('inssModal')).hide();
        await carregarAfastamentos();

    } catch (error) {
        console.error("Erro ao salvar encaminhamento INSS:", error);
        mostrarMensagem("Erro ao salvar os dados do encaminhamento.", "error");
    }
}

async function carregarAlertasPericia() {
    const container = document.getElementById('pericias-proximas-container');
    if (!container) return;

    try {
        const hoje = new Date();
        const dataLimite = new Date();
        dataLimite.setDate(dataLimite.getDate() + 10); // Busca em uma janela maior para contar dias úteis

        // Usa filtro client-side para evitar necessidade de índice composto
        const snap = await db.collection('afastamentos')
            .where('requerINSS', '==', true)
            .get();

        const alertas = [];

        snap.forEach(doc => {
            const afastamento = doc.data();
            if (!afastamento.inssDataPericia) return;
            
            const dataPericia = afastamento.inssDataPericia.toDate ? afastamento.inssDataPericia.toDate() : new Date(afastamento.inssDataPericia);
            
            // Filtra no client-side: apenas pericias dentro do limite e com até 5 dias úteis
            if (dataPericia >= hoje && dataPericia <= dataLimite) {
                const diasUteis = calcularDiasUteis(hoje, dataPericia);

                if (diasUteis <= 5) {
                    alertas.push({
                        nome: afastamento.colaborador_nome,
                        dataPericia: dataPericia,
                        diasUteis: diasUteis
                    });
                }
            }
        });

        if (alertas.length === 0) {
            container.innerHTML = '<p class="text-muted m-2">Nenhum alerta de perícia nos próximos 5 dias úteis.</p>';
            return;
        }

        container.innerHTML = alertas.sort((a, b) => a.dataPericia - b.dataPericia).map(alerta => `
            <div class="alert alert-light d-flex justify-content-between align-items-center p-2 m-1">
                <div>
                    <strong>${alerta.nome}</strong>
                    <br>
                    <small>Data da Perícia: ${alerta.dataPericia.toLocaleDateString('pt-BR')}</small>
                </div>
                <span class="badge bg-danger">${alerta.diasUteis} dia(s) útil(eis)</span>
            </div>
        `).join('');

    } catch (error) {
        console.error("Erro ao carregar alertas de perícia:", error);
        container.innerHTML = '<p class="text-danger m-2">Erro ao carregar alertas.</p>';
    }
}

function calcularDiasUteis(data1, data2) {
    let diasUteis = 0;
    let dataAtual = new Date(data1);
    while (dataAtual <= data2) {
        const diaSemana = dataAtual.getDay();
        if (diaSemana !== 0 && diaSemana !== 6) { // Não é domingo nem sábado
            diasUteis++;
        }
        dataAtual.setDate(dataAtual.getDate() + 1);
    }
    return diasUteis;
}

// Função para calcular a diferença de dias
function calcularDiferencaDias(dataInicio, dataFim) {
    if (!dataInicio) return '-';
    try {
        const inicio = dataInicio.toDate ? dataInicio.toDate() : new Date(dataInicio);
        const fim = dataFim ? (dataFim.toDate ? dataFim.toDate() : new Date(dataFim)) : new Date();

        const diffTime = Math.abs(fim - inicio);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays;
    } catch {
        return '-';
    }
}

// Funções placeholder para evitar erros
async function verDetalhesAfastamento(id) {
    const afastamento = __afastamentos_cache.find(a => a.id === id);
    alert(`Detalhes para: ${afastamento.colaborador_nome}\nMotivo: ${afastamento.motivo || 'Não informado'}`);
}

async function darBaixaAfastamento(id) {
    if (!confirm('Confirma dar baixa neste afastamento?')) return;

    try {
        await db.collection('afastamentos').doc(id).update({
            status: 'Encerrado',
            updatedAt: timestamp()
        });

        mostrarMensagem('Afastamento encerrado com sucesso!');
        await carregarAfastamentos();
    } catch (e) {
        console.error('Erro ao encerrar afastamento:', e);
        mostrarMensagem('Erro ao encerrar afastamento', 'error');
    }
}

async function editarAfastamento(afastamentoId) {
    const afastamento = __afastamentos_cache.find(a => a.id === afastamentoId);
    if (!afastamento) {
        mostrarMensagem('Afastamento não encontrado.', 'error');
        return;
    }

    // Abre o modal (que será criado se não existir) e popula os campos
    await abrirModalNovoAfastamento();

    // Aguarda um pequeno tempo para garantir que os selects estão populados
    setTimeout(() => {
        // O modal já está aberto e os dados populados, agora preenche os campos
        document.querySelector('#afastamentoModal .modal-title').textContent = 'Editar Afastamento';

        // Preenche os campos com os dados do afastamento
        document.getElementById('af_inicio').value = formatarDataParaInput(afastamento.data_inicio);
        document.getElementById('af_fim').value = formatarDataParaInput(afastamento.data_termino_prevista);
        document.getElementById('af_tipo').value = afastamento.tipo_afastamento;
        document.getElementById('af_motivo').value = afastamento.motivo || '';

        // Seleciona o funcionário e desabilita a troca
        const funcSelect = document.getElementById('af_func');
        const funcId = afastamento.funcionarioId;
        
        // Primeiro, popula o CPF manualmente do cache
        document.getElementById('af_cpf').value = afastamento.cpf || '';
        
        // Seleciona a empresa
        const empSelect = document.getElementById('af_empresa');
        if (empSelect && afastamento.empresaId) {
            empSelect.value = afastamento.empresaId;
            // Dispara evento para carregar setores
            empSelect.dispatchEvent(new Event('change'));
        }
        
        // Agora seleciona o funcionário (depois de empresa estar definida)
        setTimeout(() => {
            funcSelect.value = funcId;
            funcSelect.disabled = true; // Impede a troca de funcionário na edição
            
            // Seleciona o setor após setores serem carregados
            const setorSelect = document.getElementById('af_setor');
            if (setorSelect && afastamento.setor) {
                // Aguarda um pouco para o setor ser carregado
                setTimeout(() => {
                    setorSelect.value = afastamento.setor;
                }, 100);
            }
        }, 150);

        // Altera o botão para "Atualizar"
        const btnSalvar = document.querySelector('#afastamentoModal .btn-primary');
        btnSalvar.textContent = 'Atualizar Afastamento';
        btnSalvar.onclick = () => atualizarAfastamento(afastamentoId);
    }, 100);
}

async function atualizarAfastamento(afastamentoId) {
    try {
        const updateData = {
            data_inicio: new Date(document.getElementById('af_inicio').value.replace(/-/g, '\/')),
            data_termino_prevista: new Date(document.getElementById('af_fim').value.replace(/-/g, '\/')),
            tipo_afastamento: document.getElementById('af_tipo').value,
            motivo: document.getElementById('af_motivo').value.trim(),
            updatedAt: timestamp()
        };

        await db.collection('afastamentos').doc(afastamentoId).update(updateData);
        mostrarMensagem('Afastamento atualizado com sucesso!', 'success');
        bootstrap.Modal.getInstance(document.getElementById('afastamentoModal')).hide();
        await carregarAfastamentos();
    } catch (e) {
        console.error('Erro ao atualizar afastamento:', e);
        mostrarMensagem('Erro ao atualizar afastamento.', 'error');
    }
}

async function excluirAfastamento(id) {
    if (!confirm("Confirma a exclusão deste afastamento?")) return;
    try {
        await db.collection('afastamentos').doc(id).delete();
        mostrarMensagem("Afastamento excluído.", "info");
        await carregarAfastamentos();
    } catch (e) {
        mostrarMensagem("Erro ao excluir afastamento.", "error");
    }
}

function inicializarAfastamentos() {
    const btnNovo = document.getElementById('btn-novo-afastamento');
    if (btnNovo) {
        // Clonar para evitar listeners duplicados
        const newBtn = btnNovo.cloneNode(true);
        btnNovo.parentNode.replaceChild(newBtn, btnNovo);
        newBtn.addEventListener('click', abrirModalNovoAfastamento);
    }
    carregarAfastamentos();
}

// Adiciona uma função utilitária para formatar datas para inputs do tipo 'date'
document.addEventListener('viewsLoaded', function () {
    if (typeof formatarDataParaInput === 'undefined') {
        window.formatarDataParaInput = (data) => data ? (data.toDate ? data.toDate() : new Date(data)).toISOString().split('T')[0] : '';
    }
});

// Abrir modal de novo afastamento
function abrirModalNovoAfastamento() {
    return new Promise(async (resolve) => {
        const modalId = 'afastamentoModal';
        let modalEl = document.getElementById(modalId);

        if (!modalEl) {
            modalEl = document.createElement('div');
            modalEl.className = 'modal fade';
            modalEl.id = modalId;
            modalEl.innerHTML = `
                <div class="modal-dialog modal-lg">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">Novo Afastamento</h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <form id="form-afastamento">
                                <div class="row g-3">
                                    <div class="col-md-6">
                                        <label class="form-label">Colaborador</label>
                                        <select class="form-select" id="af_func" required></select>
                                    </div>
                                    <div class="col-md-6">
                                        <label class="form-label">CPF</label>
                                        <input type="text" class="form-control" id="af_cpf" readonly />
                                    </div>
                                    <div class="col-md-6">
                                        <label class="form-label">Empresa</label>
                                        <select class="form-select" id="af_empresa"></select>
                                    </div>
                                    <div class="col-md-6">
                                        <label class="form-label">Setor</label>
                                        <select class="form-select" id="af_setor"></select>
                                    </div>
                                    <div class="col-md-4">
                                        <label class="form-label">Início</label>
                                        <input type="date" class="form-control" id="af_inicio" required />
                                    </div>
                                    <div class="col-md-4">
                                        <label class="form-label">Término Previsto</label>
                                        <input type="date" class="form-control" id="af_fim" required />
                                    </div>
                                    <div class="col-md-4">
                                        <label class="form-label">Tipo</label>
                                        <select class="form-select" id="af_tipo" required>
                                            <option value="">Selecione</option>
                                            <option value="Doença">Doença</option>
                                            <option value="Acidente">Acidente</option>
                                            <option value="Maternidade">Maternidade</option>
                                            <option value="Outros">Outros</option>
                                        </select>
                                    </div>
                                    <div class="col-12">
                                        <label class="form-label">Motivo</label>
                                        <textarea class="form-control" id="af_motivo" rows="2"></textarea>
                                    </div>
                                </div>
                            </form>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
                            <button type="button" class="btn btn-primary" onclick="salvarNovoAfastamento()">Salvar</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(modalEl);
        }

        // Reseta o estado do modal para "Novo Afastamento" toda vez que é aberto
        const form = document.getElementById('form-afastamento');
        if (form) {
            form.reset();
        }
        const modalTitle = document.querySelector('#afastamentoModal .modal-title');
        if (modalTitle) {
            modalTitle.textContent = 'Novo Afastamento';
        }
        document.getElementById('af_func').disabled = false;
        const btnSalvar = document.querySelector('#afastamentoModal .btn-primary');
        if (btnSalvar) {
            btnSalvar.textContent = 'Salvar';
            btnSalvar.onclick = salvarNovoAfastamento;
        }

        // Popular empresas e setores
        const selEmp = document.getElementById('af_empresa');
        const selSet = document.getElementById('af_setor');
        const selFunc = document.getElementById('af_func');

        if (selEmp) {
            selEmp.innerHTML = '<option value="">Selecione</option>';
            const empSnap = await db.collection('empresas').get();

            empSnap.forEach(doc => {
                const opt = document.createElement('option');
                opt.value = doc.id;
                opt.textContent = doc.data().nome;
                selEmp.appendChild(opt);
            });

            selEmp.addEventListener('change', async function () {
                selSet.innerHTML = '<option value="">Selecione o setor</option>';
                selSet.disabled = true;
                const id = this.value;
                if (!id) return;

                const edoc = await db.collection('empresas').doc(id).get();
                const setores = Array.isArray(edoc.data()?.setores) ? edoc.data().setores : [];

                setores.forEach(s => {
                    const o = document.createElement('option');
                    o.value = s;
                    o.textContent = s;
                    selSet.appendChild(o);
                });

                selSet.disabled = setores.length === 0;
            });
        }

        // Carregar funcionarios e bind
        if (selFunc) {
            selFunc.innerHTML = '<option value="">Selecione</option>';
            const fsnap = await db.collection('funcionarios').where('status', '==', 'Ativo').orderBy('nome').get();
            const funcs = fsnap.docs.map(d => ({ id: d.id, ...d.data() }));

            funcs.forEach(f => {
                const o = document.createElement('option');
                o.value = f.id;
                o.textContent = f.nome;
                selFunc.appendChild(o);
            });

            selFunc.addEventListener('change', async function () {
                const id = this.value;
                if (!id) return;

                const f = funcs.find(x => x.id === id);
                if (!f) return;

                document.getElementById('af_cpf').value = f.cpf || '';

                // Set empresa
                if (selEmp && f.empresaId) {
                    selEmp.value = f.empresaId;

                    const edoc = await db.collection('empresas').doc(f.empresaId).get();
                    const setores = Array.isArray(edoc.data()?.setores) ? edoc.data().setores : [];

                    selSet.innerHTML = '<option value="">Selecione o setor</option>';
                    setores.forEach(s => {
                        const o = document.createElement('option');
                        o.value = s;
                        o.textContent = s;
                        selSet.appendChild(o);
                    });

                    selSet.disabled = setores.length === 0;
                    if (f.setor) selSet.value = f.setor;
                }
            });
        }

        // Data padrão
        const inicioInput = document.getElementById('af_inicio');
        const fimInput = document.getElementById('af_fim');
        if (inicioInput) inicioInput.valueAsDate = new Date();
        if (fimInput) fimInput.valueAsDate = new Date();

        new bootstrap.Modal(modalEl).show();
        
        // Resolve após o modal ser mostrado
        resolve();
    });
}

// Salvar novo afastamento
async function salvarNovoAfastamento() {
    try {
        const funcSelect = document.getElementById('af_func');
        const funcId = funcSelect.value;
        const funcionarioNome = funcSelect.options[funcSelect.selectedIndex]?.text || '';
        const cpf = document.getElementById('af_cpf').value.trim();
        const empresaId = document.getElementById('af_empresa').value;
        const setor = document.getElementById('af_setor').value;
        const inicio = document.getElementById('af_inicio').value;
        const fim = document.getElementById('af_fim').value;
        const tipo = document.getElementById('af_tipo').value;
        const motivo = document.getElementById('af_motivo').value.trim();

        if (!funcionarioNome || !cpf || !inicio || !fim || !tipo) {
            mostrarMensagem('Preencha os campos obrigatórios', 'warning');
            return;
        }

        const inicioDate = new Date(inicio.replace(/-/g, '\/'));
        const fimDate = new Date(fim.replace(/-/g, '\/'));

        if (isNaN(inicioDate) || isNaN(fimDate) || fimDate <= inicioDate) {
            mostrarMensagem('Datas inválidas', 'warning');
            return;
        }

        const user = firebase.auth().currentUser;

        await db.collection('afastamentos').add({
            colaborador_nome: funcionarioNome,
            funcionarioId: funcId,
            cpf: cpf,
            empresaId: empresaId || null,
            setor: setor || null,
            data_inicio: inicioDate,
            data_termino_prevista: fimDate,
            tipo_afastamento: tipo,
            motivo: motivo || null,
            status: 'Pendente',
            requerINSS: false,
            criado_em: firebase.firestore.FieldValue.serverTimestamp(),
            createdByUid: user ? user.uid : null
        });

        mostrarMensagem('Afastamento cadastrado com sucesso!');
        const modalEl = document.getElementById('afastamentoModal');
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();

        await carregarAfastamentos();
    } catch (e) {
        console.error('Erro ao salvar afastamento:', e);
        mostrarMensagem('Erro ao salvar afastamento', 'error');
    }
}

// Função para mostrar mensagens (assumindo que existe)
function mostrarMensagem(mensagem, tipo = 'success') {
    // Implementação básica - adapte conforme sua aplicação
    alert(`${tipo.toUpperCase()}: ${mensagem}`);
}

// Função genérica para abrir um modal com título e corpo customizados
function abrirModalGenerico(titulo, corpo) {
    const modalId = 'modalGenerico';
    let modalEl = document.getElementById(modalId);

    if (!modalEl) {
        modalEl = document.createElement('div');
        modalEl.id = modalId;
        modalEl.className = 'modal fade';
        modalEl.innerHTML = `
            <div class="modal-dialog">
                <div class="modal-content">
                    <div class="modal-header"><h5 class="modal-title" id="modalGenericoTitulo"></h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
                    <div class="modal-body" id="modalGenericoCorpo"></div>
                    <div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Fechar</button></div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);
    }

    document.getElementById('modalGenericoTitulo').textContent = titulo;
    document.getElementById('modalGenericoCorpo').innerHTML = corpo;
    new bootstrap.Modal(modalEl).show();
}

window.abrirModalEfetivarAfastamento = function(id) {
    document.getElementById('efetivar-afastamento-id').value = id;
    document.getElementById('form-efetivar-afastamento').reset();
    const modal = new bootstrap.Modal(document.getElementById('modalEfetivarAfastamento'));
    modal.show();
}

window.confirmarEfetivacao = async function() {
    const id = document.getElementById('efetivar-afastamento-id').value;
    const dataRetorno = document.getElementById('efetivar-data-retorno').value;

    if (!dataRetorno) {
        mostrarMensagem('Informe a previsão de retorno.', 'warning');
        return;
    }

    try {
        const afastDoc = await db.collection('afastamentos').doc(id).get();
        if (afastDoc.exists) {
            const funcId = afastDoc.data().funcionarioId;
            if (funcId) {
                await db.collection('funcionarios').doc(funcId).update({
                    condicao: 'Afastado'
                });
            }
        }

        await db.collection('afastamentos').doc(id).update({
            status: 'Ativo',
            data_termino_prevista: dataRetorno,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        
        mostrarMensagem('Afastamento efetivado com sucesso!', 'success');
        bootstrap.Modal.getInstance(document.getElementById('modalEfetivarAfastamento')).hide();
        await carregarAfastamentos();
    } catch (e) {
        console.error("Erro ao efetivar:", e);
        mostrarMensagem('Erro ao efetivar afastamento.', 'error');
    }
}

window.declinarAfastamento = async function(id) {
    if (!confirm('Tem certeza que deseja declinar este afastamento?')) return;

    try {
        await db.collection('afastamentos').doc(id).update({
            status: 'Declinado',
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        
        mostrarMensagem('Afastamento declinado.', 'info');
        await carregarAfastamentos();
    } catch (e) {
        console.error("Erro ao declinar:", e);
        mostrarMensagem('Erro ao declinar afastamento.', 'error');
    }
}

window.sincronizarAfastamentosLegados = async function() {
    try {
        mostrarMensagem('Sincronizando afastamentos existentes...', 'info');
        const snap = await db.collection('afastamentos').where('status', '==', 'Ativo').get();
        let contagem = 0;
        const batch = db.batch();

        for (const doc of snap.docs) {
            const data = doc.data();
            if (data.funcionarioId) {
                const funcRef = db.collection('funcionarios').doc(data.funcionarioId);
                const funcDoc = await funcRef.get();
                if (funcDoc.exists && (!funcDoc.data().condicao || !funcDoc.data().condicao.startsWith('Afastado'))) {
                    batch.update(funcRef, { condicao: 'Afastado' });
                    contagem++;
                }
            }
        }

        if (contagem > 0) {
            await batch.commit();
            mostrarMensagem(`Sincronização concluída! ${contagem} colaboradores atualizados para "Afastado".`, 'success');
        } else {
            mostrarMensagem('Nenhum colaborador precisava de atualização.', 'info');
        }
    } catch (e) {
        console.error("Erro ao sincronizar legados:", e);
        mostrarMensagem('Erro ao sincronizar afastamentos legados.', 'error');
    }
}


// Exportação completa de Afastamentos para Excel (.xlsx) com Previsão de Retorno
window.exportarAfastamentosExcel = async function() {
    try {
        if (typeof XLSX === 'undefined') {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
            script.onload = () => window.exportarAfastamentosExcel();
            document.head.appendChild(script);
            return;
        }

        const [afSnap, funcSnap] = await Promise.all([
            db.collection('afastamentos').get(),
            db.collection('funcionarios').get()
        ]);

        const funcMap = new Map();
        funcSnap.forEach(d => funcMap.set(d.id, d.data()));

        const fmtDt = (v) => {
            if (!v) return '-';
            const dt = v.toDate ? v.toDate() : new Date(typeof v === 'string' && v.length === 10 ? `${v}T12:00:00` : v);
            return !isNaN(dt.getTime()) ? dt.toLocaleDateString('pt-BR') : String(v);
        };

        const rows = afSnap.docs.map(doc => {
            const a = doc.data();
            const f = funcMap.get(a.funcionarioId) || {};
            return {
                'Colaborador': a.funcionarioNome || f.nome || 'N/I',
                'Setor': a.setor || f.setor || 'N/I',
                'Tipo': a.tipo || 'Afastamento',
                'CID': a.cid || '-',
                'Data Início': fmtDt(a.dataInicio || a.data_inicio),
                'Previsão de Retorno': fmtDt(a.dataRetorno || a.dataFim || a.previsaoRetorno),
                'Perícia INSS': fmtDt(a.dataPericia),
                'Status': a.status || 'Pendente',
                'Observações': a.observacao || a.motivo || ''
            };
        });

        if (rows.length === 0) {
            if (typeof mostrarMensagem === 'function') mostrarMensagem('Nenhum afastamento encontrado para exportar.', 'warning');
            return;
        }

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(rows);
        ws['!cols'] = [{ wch: 32 }, { wch: 22 }, { wch: 24 }, { wch: 12 }, { wch: 14 }, { wch: 20 }, { wch: 15 }, { wch: 14 }, { wch: 36 }];
        XLSX.utils.book_append_sheet(wb, ws, 'Afastamentos');
        XLSX.writeFile(wb, `Afastamentos_${new Date().toISOString().split('T')[0]}.xlsx`);
        if (typeof mostrarMensagem === 'function') mostrarMensagem('Afastamentos exportados para Excel com sucesso!', 'success');
    } catch (err) {
        console.error('[Afastamentos] Erro ao exportar Excel:', err);
        if (typeof mostrarMensagem === 'function') mostrarMensagem('Erro ao exportar afastamentos: ' + err.message, 'error');
    }
};
