/**
 * Módulo de Controle de Estoque Multi-Empresa (Nexter)
 * - Estoque isolado por empresa (coleções: estoque_itens, estoque_movimentacoes, estoque_xml_importados)
 * - Lançamento manual (Entrada, Saída, Transferência entre empresas)
 * - Lançamento automático via XML NF-e (parser nativo DOMParser)
 * - Controle integrado de EPIs (sincronização com epi_estoque)
 */

let __estoque_empresas = [];
let __estoque_empresa_ativa = '';
let __estoque_itens_cache = [];
let __estoque_movs_cache = [];
let __estoque_xml_atual = null;

async function inicializarControleEstoque() {
    await carregarEmpresasEstoque();
    if (__estoque_empresa_ativa) {
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    }
}

async function carregarEmpresasEstoque() {
    const select = document.getElementById('estoque-empresa-select');
    if (!select) return;

    try {
        const snap = await db.collection('empresas').orderBy('nome').get();
        __estoque_empresas = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        if (__estoque_empresas.length === 0) {
            select.innerHTML = '<option value="">Nenhuma empresa cadastrada</option>';
            __estoque_empresa_ativa = '';
            return;
        }

        if (!__estoque_empresa_ativa || !__estoque_empresas.some(e => e.id === __estoque_empresa_ativa)) {
            __estoque_empresa_ativa = __estoque_empresas[0].id;
        }

        select.innerHTML = __estoque_empresas.map(e =>
            `<option value="${e.id}">${e.nome || e.razaoSocial || e.id}</option>`
        ).join('');
        select.value = __estoque_empresa_ativa;
    } catch (err) {
        console.error('[Estoque] Erro ao carregar empresas:', err);
        select.innerHTML = '<option value="">Erro ao carregar empresas</option>';
    }
}

async function aoMudarEmpresaEstoque() {
    const select = document.getElementById('estoque-empresa-select');
    if (!select) return;
    __estoque_empresa_ativa = select.value;
    limparPreviewXmlEstoque();
    await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
}

async function carregarDadosEstoqueEmpresa(empresaId) {
    if (!empresaId) return;
    const tbody = document.getElementById('estoque-tabela-tbody');
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center py-4 text-muted"><span class="spinner-border spinner-border-sm me-2"></span> Carregando estoque da empresa...</td></tr>';
    }

    try {
        const [itensSnap, movsSnap] = await Promise.all([
            db.collection('estoque_itens').where('empresaId', '==', empresaId).get(),
            db.collection('estoque_movimentacoes').where('empresaId', '==', empresaId).get()
        ]);

        __estoque_itens_cache = itensSnap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));

        __estoque_movs_cache = movsSnap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => {
                const da = a.criadoEm?.toDate ? a.criadoEm.toDate().getTime() : new Date(a.criadoEm || 0).getTime();
                const dbVal = b.criadoEm?.toDate ? b.criadoEm.toDate().getTime() : new Date(b.criadoEm || 0).getTime();
                return dbVal - da;
            });

        atualizarKpisEstoque();
        renderizarTabelaEstoque();
        renderizarTabelaEpisEstoque();
        renderizarMovimentacoesEstoque();
    } catch (err) {
        console.error('[Estoque] Erro ao carregar dados:', err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="text-center py-4 text-danger">Erro ao carregar estoque: ${err.message}</td></tr>`;
    }
}

function formatarMoedaEstoque(valor) {
    return (Number(valor) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function escapeHtmlEstoque(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function atualizarKpisEstoque() {
    let totalQtd = 0;
    let totalValor = 0;
    let totalEpis = 0;
    let totalBaixo = 0;

    __estoque_itens_cache.forEach(item => {
        const qtd = Number(item.quantidade || 0);
        const min = Number(item.estoqueMinimo || 0);
        const custo = Number(item.custoUnitario || 0);
        totalQtd += qtd;
        totalValor += qtd * custo;
        if (String(item.categoria || '').toUpperCase() === 'EPI') totalEpis++;
        if (min > 0 && qtd <= min) totalBaixo++;
    });

    const setEl = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setEl('estoque-kpi-itens', String(__estoque_itens_cache.length));
    setEl('estoque-kpi-qtd', totalQtd.toLocaleString('pt-BR'));
    setEl('estoque-kpi-valor', formatarMoedaEstoque(totalValor));
    setEl('estoque-kpi-epis', String(totalEpis));
    setEl('estoque-kpi-baixo', String(totalBaixo));
}

function renderizarTabelaEstoque() {
    const tbody = document.getElementById('estoque-tabela-tbody');
    if (!tbody) return;

    const busca = (document.getElementById('estoque-filtro-busca')?.value || '').toLowerCase().trim();
    const cat = document.getElementById('estoque-filtro-categoria')?.value || '';
    const nivel = document.getElementById('estoque-filtro-nivel')?.value || '';

    const filtrados = __estoque_itens_cache.filter(item => {
        if (cat && item.categoria !== cat) return false;
        const qtd = Number(item.quantidade || 0);
        const min = Number(item.estoqueMinimo || 0);
        if (nivel === 'baixo' && !(min > 0 && qtd <= min)) return false;
        if (nivel === 'zerado' && qtd > 0) return false;
        if (busca) {
            const hay = `${item.codigo || ''} ${item.nome || ''} ${item.ca || ''} ${item.categoria || ''}`.toLowerCase();
            if (!hay.includes(busca)) return false;
        }
        return true;
    });

    if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center py-4 text-muted">Nenhum item encontrado para esta empresa.</td></tr>';
        return;
    }

    tbody.innerHTML = filtrados.map(item => {
        const qtd = Number(item.quantidade || 0);
        const min = Number(item.estoqueMinimo || 0);
        const custo = Number(item.custoUnitario || 0);
        const total = qtd * custo;
        const isBaixo = min > 0 && qtd <= min;
        const isEpi = String(item.categoria || '').toUpperCase() === 'EPI';
        const saldoClass = qtd <= 0 ? 'bg-danger' : (isBaixo ? 'bg-warning text-dark' : 'bg-success');

        return `
            <tr>
                <td class="ps-3 font-monospace small">${escapeHtmlEstoque(item.codigo || '-')}</td>
                <td>
                    <div class="fw-semibold text-dark">${escapeHtmlEstoque(item.nome)}</div>
                    ${isEpi && item.ca ? `<div class="small text-muted">CA: ${escapeHtmlEstoque(item.ca)}</div>` : ''}
                </td>
                <td>
                    <span class="badge ${isEpi ? 'bg-warning text-dark' : 'bg-light text-dark border'}">${escapeHtmlEstoque(item.categoria || 'Outros')}</span>
                </td>
                <td class="text-center small">${escapeHtmlEstoque(item.unidade || 'UN')}</td>
                <td class="text-center"><span class="badge ${saldoClass} px-2">${qtd}</span></td>
                <td class="text-center small text-muted">${min}</td>
                <td class="text-end small">${formatarMoedaEstoque(custo)}</td>
                <td class="text-end small fw-semibold">${formatarMoedaEstoque(total)}</td>
                <td class="text-center text-nowrap">
                    <button class="btn btn-sm btn-outline-success py-0 px-1" onclick="abrirModalMovimentacaoEstoque('entrada', '${item.id}')" title="Entrada"><i class="fas fa-plus"></i></button>
                    <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="abrirModalMovimentacaoEstoque('saida', '${item.id}')" title="Saída"><i class="fas fa-minus"></i></button>
                    <button class="btn btn-sm btn-outline-primary py-0 px-1" onclick="abrirModalEditarItemEstoque('${item.id}')" title="Editar"><i class="fas fa-edit"></i></button>
                    <button class="btn btn-sm btn-outline-secondary py-0 px-1" onclick="excluirItemEstoque('${item.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

function renderizarTabelaEpisEstoque() {
    const tbody = document.getElementById('estoque-epis-tbody');
    if (!tbody) return;

    const epis = __estoque_itens_cache.filter(i => String(i.categoria || '').toUpperCase() === 'EPI');
    if (epis.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-muted">Nenhum EPI cadastrado para esta empresa. Clique em "Novo EPI" ou "Importar EPIs Legados".</td></tr>';
        return;
    }

    tbody.innerHTML = epis.map(item => {
        const qtd = Number(item.quantidade || 0);
        const min = Number(item.estoqueMinimo || 0);
        const saldoClass = qtd <= 0 ? 'bg-danger' : (min > 0 && qtd <= min ? 'bg-warning text-dark' : 'bg-success');

        return `
            <tr>
                <td class="ps-3 font-monospace small">${escapeHtmlEstoque(item.codigo || '-')}</td>
                <td class="fw-semibold">${escapeHtmlEstoque(item.nome)}</td>
                <td class="text-center font-monospace small">${escapeHtmlEstoque(item.ca || '-')}</td>
                <td class="text-center small">${escapeHtmlEstoque(item.validadeCa || '-')}</td>
                <td class="text-center"><span class="badge ${saldoClass} px-2">${qtd}</span></td>
                <td class="text-center small text-muted">${min}</td>
                <td class="text-end small">${formatarMoedaEstoque(item.custoUnitario || 0)}</td>
                <td class="text-center text-nowrap">
                    <button class="btn btn-sm btn-outline-success py-0 px-1" onclick="abrirModalMovimentacaoEstoque('entrada', '${item.id}')" title="Entrada EPI"><i class="fas fa-plus"></i></button>
                    <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="abrirModalMovimentacaoEstoque('saida', '${item.id}')" title="Saída EPI"><i class="fas fa-minus"></i></button>
                    <button class="btn btn-sm btn-outline-primary py-0 px-1" onclick="abrirModalEditarItemEstoque('${item.id}')" title="Editar EPI"><i class="fas fa-edit"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

function renderizarMovimentacoesEstoque() {
    const tbody = document.getElementById('estoque-mov-tbody');
    if (!tbody) return;

    const filtroTipo = document.getElementById('estoque-filtro-tipo-mov')?.value || '';
    const lista = __estoque_movs_cache.filter(m => !filtroTipo || m.tipo === filtroTipo);

    if (lista.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-muted">Nenhuma movimentação encontrada.</td></tr>';
        return;
    }

    const labelTipo = {
        entrada_manual: { txt: 'Entrada Manual', cls: 'bg-success' },
        entrada_xml: { txt: 'Entrada XML NF-e', cls: 'bg-primary' },
        saida_manual: { txt: 'Saída Manual', cls: 'bg-danger' },
        transferencia_saida: { txt: 'Transf. Saída', cls: 'bg-warning text-dark' },
        transferencia_entrada: { txt: 'Transf. Entrada', cls: 'bg-info text-dark' }
    };

    tbody.innerHTML = lista.slice(0, 200).map(m => {
        const dt = m.criadoEm?.toDate ? m.criadoEm.toDate() : new Date(m.criadoEm || Date.now());
        const dtStr = !isNaN(dt.getTime()) ? dt.toLocaleString('pt-BR') : '-';
        const info = labelTipo[m.tipo] || { txt: m.tipo || '-', cls: 'bg-secondary' };
        const sinal = String(m.tipo || '').includes('saida') ? '-' : '+';

        return `
            <tr>
                <td class="ps-3 small font-monospace">${dtStr}</td>
                <td><span class="badge ${info.cls}">${info.txt}</span></td>
                <td class="small fw-semibold">${escapeHtmlEstoque(m.itemNome || '-')}</td>
                <td class="text-center small">${escapeHtmlEstoque(m.categoria || '-')}</td>
                <td class="text-center fw-bold ${sinal === '-' ? 'text-danger' : 'text-success'}">${sinal}${Number(m.quantidade || 0)}</td>
                <td class="text-end small">${formatarMoedaEstoque(m.custoUnitario || 0)}</td>
                <td class="small text-muted">${escapeHtmlEstoque(m.observacao || m.numeroNfe || '-')}</td>
                <td class="small">${escapeHtmlEstoque(m.usuario || '-')}</td>
            </tr>
        `;
    }).join('');
}

// -------------------------------------------------------------------------
// Sincronização de EPIs com epi_estoque (mantém compatibilidade com menu EPI)
// -------------------------------------------------------------------------
async function sincronizarItemComEpiEstoque(itemData, itemId) {
    if (String(itemData.categoria || '').toUpperCase() !== 'EPI') return;
    try {
        const epiDocId = itemData.epiEstoqueId || `est_${itemId}`;
        await db.collection('epi_estoque').doc(epiDocId).set({
            codigo: itemData.codigo || '',
            descricao: itemData.nome || '',
            ca: itemData.ca || '',
            validadeCa: itemData.validadeCa || '',
            quantidade: Number(itemData.quantidade || 0),
            estoqueMinimo: Number(itemData.estoqueMinimo || 0),
            valorUnitario: Number(itemData.custoUnitario || 0),
            empresaId: itemData.empresaId,
            estoqueItemId: itemId,
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
    } catch (e) {
        console.warn('[Estoque] Aviso ao sincronizar com epi_estoque:', e);
    }
}

async function importarEpisLegadosParaEmpresa() {
    if (!__estoque_empresa_ativa) {
        mostrarMensagem('Selecione uma empresa primeiro.', 'warning');
        return;
    }
    if (!confirm('Importar os EPIs cadastrados no módulo antigo (epi_estoque) para o estoque desta empresa?')) return;

    try {
        const snap = await db.collection('epi_estoque').get();
        if (snap.empty) {
            mostrarMensagem('Nenhum EPI encontrado em epi_estoque.', 'info');
            return;
        }

        let importados = 0;
        const existentesPorEpiId = new Set(__estoque_itens_cache.map(i => i.epiEstoqueId).filter(Boolean));
        const existentesPorNome = new Set(__estoque_itens_cache.map(i => String(i.nome || '').toLowerCase().trim()));

        for (const doc of snap.docs) {
            const e = doc.data();
            const nome = (e.descricao || e.nome || '').trim();
            if (!nome) continue;
            if (existentesPorEpiId.has(doc.id) || existentesPorNome.has(nome.toLowerCase())) continue;

            await db.collection('estoque_itens').add({
                empresaId: __estoque_empresa_ativa,
                codigo: e.codigo || `EPI-${doc.id.slice(0, 6).toUpperCase()}`,
                nome,
                categoria: 'EPI',
                unidade: e.unidade || 'UN',
                quantidade: Number(e.quantidade || 0),
                estoqueMinimo: Number(e.estoqueMinimo || 5),
                custoUnitario: Number(e.valorUnitario || e.custoUnitario || 0),
                ca: e.ca || '',
                validadeCa: e.validadeCa || '',
                epiEstoqueId: doc.id,
                criadoEm: firebase.firestore.FieldValue.serverTimestamp()
            });
            importados++;
        }

        mostrarMensagem(`${importados} EPI(s) importado(s) para o estoque desta empresa!`, 'success');
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    } catch (err) {
        console.error('[Estoque] Erro ao importar EPIs legados:', err);
        mostrarMensagem('Erro ao importar EPIs: ' + err.message, 'error');
    }
}

// -------------------------------------------------------------------------
// Cadastro / Edição / Exclusão de Itens de Estoque
// -------------------------------------------------------------------------
function abrirModalNovoItemEstoque(categoriaPadrao = 'Almoxarifado / Produção') {
    if (!__estoque_empresa_ativa) {
        mostrarMensagem('Selecione uma empresa primeiro.', 'warning');
        return;
    }
    abrirFormularioItemEstoque(null, categoriaPadrao);
}

function abrirModalEditarItemEstoque(itemId) {
    const item = __estoque_itens_cache.find(i => i.id === itemId);
    if (!item) return;
    abrirFormularioItemEstoque(item, item.categoria || 'Outros');
}

function abrirFormularioItemEstoque(item, categoriaInicial) {
    const isEdit = Boolean(item);
    const cat = isEdit ? (item.categoria || 'Outros') : categoriaInicial;
    const html = `
        <form id="form-item-estoque">
            <input type="hidden" id="est-item-id" value="${isEdit ? item.id : ''}">
            <div class="row g-3">
                <div class="col-md-4">
                    <label class="form-label small fw-semibold">Código</label>
                    <input type="text" id="est-item-codigo" class="form-control form-control-sm" value="${escapeHtmlEstoque(item?.codigo || '')}" placeholder="Ex.: EPI-001">
                </div>
                <div class="col-md-8">
                    <label class="form-label small fw-semibold">Nome / Descrição *</label>
                    <input type="text" id="est-item-nome" class="form-control form-control-sm" value="${escapeHtmlEstoque(item?.nome || '')}" required>
                </div>
                <div class="col-md-5">
                    <label class="form-label small fw-semibold">Categoria *</label>
                    <select id="est-item-categoria" class="form-select form-select-sm" onchange="toggleCamposEpiModalEstoque()">
                        ${['EPI', 'Almoxarifado / Produção', 'Manutenção', 'Escritório / TI', 'Limpeza', 'Outros'].map(c =>
                            `<option value="${c}" ${c === cat ? 'selected' : ''}>${c}</option>`
                        ).join('')}
                    </select>
                </div>
                <div class="col-md-3">
                    <label class="form-label small fw-semibold">Unidade</label>
                    <input type="text" id="est-item-unidade" class="form-control form-control-sm" value="${escapeHtmlEstoque(item?.unidade || 'UN')}">
                </div>
                <div class="col-md-4">
                    <label class="form-label small fw-semibold">Custo Unitário (R$)</label>
                    <input type="number" step="0.01" min="0" id="est-item-custo" class="form-control form-control-sm" value="${Number(item?.custoUnitario || 0)}">
                </div>
                <div class="col-md-6">
                    <label class="form-label small fw-semibold">${isEdit ? 'Saldo Atual' : 'Saldo Inicial'}</label>
                    <input type="number" step="0.01" min="0" id="est-item-qtd" class="form-control form-control-sm" value="${Number(item?.quantidade || 0)}">
                </div>
                <div class="col-md-6">
                    <label class="form-label small fw-semibold">Estoque Mínimo</label>
                    <input type="number" step="0.01" min="0" id="est-item-min" class="form-control form-control-sm" value="${Number(item?.estoqueMinimo || 5)}">
                </div>
                <div class="col-md-6 est-campo-epi ${cat === 'EPI' ? '' : 'd-none'}">
                    <label class="form-label small fw-semibold">Número do C.A. (EPI)</label>
                    <input type="text" id="est-item-ca" class="form-control form-control-sm" value="${escapeHtmlEstoque(item?.ca || '')}" placeholder="Ex.: 12345">
                </div>
                <div class="col-md-6 est-campo-epi ${cat === 'EPI' ? '' : 'd-none'}">
                    <label class="form-label small fw-semibold">Validade do C.A.</label>
                    <input type="date" id="est-item-val-ca" class="form-control form-control-sm" value="${escapeHtmlEstoque(item?.validadeCa || '')}">
                </div>
            </div>
        </form>
    `;

    abrirModalGenerico(
        isEdit ? '<i class="fas fa-edit text-primary me-2"></i> Editar Item de Estoque' : '<i class="fas fa-plus-circle text-primary me-2"></i> Novo Item de Estoque',
        html,
        `<button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
         <button type="button" class="btn btn-primary" onclick="salvarItemEstoque()"><i class="fas fa-save me-1"></i> Salvar</button>`
    );
}

function toggleCamposEpiModalEstoque() {
    const isEpi = document.getElementById('est-item-categoria')?.value === 'EPI';
    document.querySelectorAll('.est-campo-epi').forEach(el => el.classList.toggle('d-none', !isEpi));
}

async function salvarItemEstoque() {
    const id = document.getElementById('est-item-id')?.value || '';
    const nome = (document.getElementById('est-item-nome')?.value || '').trim();
    if (!nome) {
        mostrarMensagem('Informe o nome do produto.', 'warning');
        return;
    }

    const payload = {
        empresaId: __estoque_empresa_ativa,
        codigo: (document.getElementById('est-item-codigo')?.value || '').trim() || `IT-${Date.now().toString().slice(-5)}`,
        nome,
        categoria: document.getElementById('est-item-categoria')?.value || 'Outros',
        unidade: (document.getElementById('est-item-unidade')?.value || 'UN').trim().toUpperCase(),
        custoUnitario: parseFloat(document.getElementById('est-item-custo')?.value || '0') || 0,
        quantidade: parseFloat(document.getElementById('est-item-qtd')?.value || '0') || 0,
        estoqueMinimo: parseFloat(document.getElementById('est-item-min')?.value || '0') || 0,
        ca: (document.getElementById('est-item-ca')?.value || '').trim(),
        validadeCa: document.getElementById('est-item-val-ca')?.value || '',
        atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
        let savedId = id;
        if (id) {
            await db.collection('estoque_itens').doc(id).update(payload);
        } else {
            payload.criadoEm = firebase.firestore.FieldValue.serverTimestamp();
            const ref = await db.collection('estoque_itens').add(payload);
            savedId = ref.id;
            if (payload.quantidade > 0) {
                const user = firebase.auth().currentUser;
                await db.collection('estoque_movimentacoes').add({
                    empresaId: __estoque_empresa_ativa,
                    itemId: savedId,
                    itemNome: payload.nome,
                    categoria: payload.categoria,
                    tipo: 'entrada_manual',
                    quantidade: payload.quantidade,
                    custoUnitario: payload.custoUnitario,
                    observacao: 'Saldo inicial de cadastro',
                    usuario: user ? (user.displayName || user.email) : 'Sistema',
                    criadoEm: firebase.firestore.FieldValue.serverTimestamp()
                });
            }
        }

        await sincronizarItemComEpiEstoque(payload, savedId);
        bootstrap.Modal.getInstance(document.getElementById('modalGenerico'))?.hide();
        mostrarMensagem('Item salvo com sucesso!', 'success');
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    } catch (err) {
        console.error('[Estoque] Erro ao salvar item:', err);
        mostrarMensagem('Erro ao salvar item: ' + err.message, 'error');
    }
}

async function excluirItemEstoque(itemId) {
    if (!confirm('Deseja excluir este item do estoque da empresa?')) return;
    try {
        await db.collection('estoque_itens').doc(itemId).delete();
        mostrarMensagem('Item excluído.', 'success');
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    } catch (err) {
        mostrarMensagem('Erro ao excluir item: ' + err.message, 'error');
    }
}

// -------------------------------------------------------------------------
// Movimentação Manual (Entrada / Saída) e Transferência entre Empresas
// -------------------------------------------------------------------------
function abrirModalMovimentacaoEstoque(tipo, itemIdPre = '') {
    if (!__estoque_empresa_ativa || __estoque_itens_cache.length === 0) {
        mostrarMensagem('Cadastre ao menos um item na empresa selecionada antes de movimentar.', 'warning');
        return;
    }

    const isEntrada = tipo === 'entrada';
    const options = __estoque_itens_cache.map(i =>
        `<option value="${i.id}" ${i.id === itemIdPre ? 'selected' : ''}>${escapeHtmlEstoque(i.nome)} (Saldo: ${i.quantidade || 0} ${i.unidade || 'UN'})</option>`
    ).join('');

    const html = `
        <div class="row g-3">
            <input type="hidden" id="mov-est-tipo" value="${tipo}">
            <div class="col-12">
                <label class="form-label small fw-semibold">Item *</label>
                <select id="mov-est-item" class="form-select form-select-sm">${options}</select>
            </div>
            <div class="col-md-6">
                <label class="form-label small fw-semibold">Quantidade *</label>
                <input type="number" step="0.01" min="0.01" id="mov-est-qtd" class="form-control form-control-sm" value="1">
            </div>
            <div class="col-md-6">
                <label class="form-label small fw-semibold">Custo Unitário (R$)</label>
                <input type="number" step="0.01" min="0" id="mov-est-custo" class="form-control form-control-sm" placeholder="Opcional (mantém atual)">
            </div>
            <div class="col-12">
                <label class="form-label small fw-semibold">Observação / NF-e / Destino</label>
                <input type="text" id="mov-est-obs" class="form-control form-control-sm" placeholder="${isEntrada ? 'Ex.: Compra avulsa / Fornecedor X' : 'Ex.: Retirada setor produção / Entrega colaborador'}">
            </div>
        </div>
    `;

    abrirModalGenerico(
        isEntrada ? '<i class="fas fa-arrow-down text-success me-2"></i> Entrada Manual de Estoque' : '<i class="fas fa-arrow-up text-danger me-2"></i> Saída Manual de Estoque',
        html,
        `<button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
         <button type="button" class="btn ${isEntrada ? 'btn-success' : 'btn-danger'}" onclick="confirmarMovimentacaoManualEstoque()">Confirmar</button>`
    );
}

async function confirmarMovimentacaoManualEstoque() {
    const tipo = document.getElementById('mov-est-tipo')?.value;
    const itemId = document.getElementById('mov-est-item')?.value;
    const qtd = parseFloat(document.getElementById('mov-est-qtd')?.value || '0');
    const custoInformado = document.getElementById('mov-est-custo')?.value;
    const obs = (document.getElementById('mov-est-obs')?.value || '').trim();

    if (!itemId || !(qtd > 0)) {
        mostrarMensagem('Informe um item e uma quantidade válida.', 'warning');
        return;
    }

    const item = __estoque_itens_cache.find(i => i.id === itemId);
    if (!item) return;

    const saldoAtual = Number(item.quantidade || 0);
    const novoSaldo = tipo === 'entrada' ? saldoAtual + qtd : saldoAtual - qtd;
    if (novoSaldo < 0) {
        mostrarMensagem(`Saldo insuficiente! Saldo atual: ${saldoAtual}.`, 'warning');
        return;
    }

    const custoFinal = custoInformado !== '' ? parseFloat(custoInformado) : Number(item.custoUnitario || 0);
    const user = firebase.auth().currentUser;

    try {
        await db.collection('estoque_itens').doc(itemId).update({
            quantidade: novoSaldo,
            custoUnitario: custoFinal,
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });

        await db.collection('estoque_movimentacoes').add({
            empresaId: __estoque_empresa_ativa,
            itemId,
            itemNome: item.nome,
            categoria: item.categoria || 'Outros',
            tipo: tipo === 'entrada' ? 'entrada_manual' : 'saida_manual',
            quantidade: qtd,
            custoUnitario: custoFinal,
            observacao: obs || (tipo === 'entrada' ? 'Entrada manual' : 'Saída manual'),
            usuario: user ? (user.displayName || user.email) : 'Sistema',
            criadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });

        await sincronizarItemComEpiEstoque({ ...item, quantidade: novoSaldo, custoUnitario: custoFinal }, itemId);
        bootstrap.Modal.getInstance(document.getElementById('modalGenerico'))?.hide();
        mostrarMensagem('Movimentação registrada com sucesso!', 'success');
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    } catch (err) {
        mostrarMensagem('Erro ao movimentar estoque: ' + err.message, 'error');
    }
}

function abrirModalTransferenciaEstoque() {
    if (__estoque_empresas.length < 2) {
        mostrarMensagem('É necessário ter ao menos 2 empresas cadastradas para transferir estoque.', 'info');
        return;
    }
    if (__estoque_itens_cache.length === 0) {
        mostrarMensagem('Não há itens na empresa atual para transferir.', 'warning');
        return;
    }

    const destOptions = __estoque_empresas
        .filter(e => e.id !== __estoque_empresa_ativa)
        .map(e => `<option value="${e.id}">${escapeHtmlEstoque(e.nome || e.razaoSocial || e.id)}</option>`)
        .join('');

    const itemOptions = __estoque_itens_cache
        .filter(i => Number(i.quantidade || 0) > 0)
        .map(i => `<option value="${i.id}">${escapeHtmlEstoque(i.nome)} (Disp.: ${i.quantidade})</option>`)
        .join('');

    if (!itemOptions) {
        mostrarMensagem('Não há itens com saldo positivo para transferir.', 'warning');
        return;
    }

    abrirModalGenerico(
        '<i class="fas fa-truck-ramp-box text-primary me-2"></i> Transferir Estoque entre Empresas',
        `
            <div class="row g-3">
                <div class="col-12">
                    <label class="form-label small fw-semibold">Empresa de Destino</label>
                    <select id="transf-est-destino" class="form-select form-select-sm">${destOptions}</select>
                </div>
                <div class="col-md-8">
                    <label class="form-label small fw-semibold">Item</label>
                    <select id="transf-est-item" class="form-select form-select-sm">${itemOptions}</select>
                </div>
                <div class="col-md-4">
                    <label class="form-label small fw-semibold">Quantidade</label>
                    <input type="number" step="0.01" min="0.01" id="transf-est-qtd" class="form-control form-control-sm" value="1">
                </div>
            </div>
        `,
        `<button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
         <button type="button" class="btn btn-primary" onclick="confirmarTransferenciaEstoque()">Confirmar Transferência</button>`
    );
}

async function confirmarTransferenciaEstoque() {
    const destinoId = document.getElementById('transf-est-destino')?.value;
    const itemId = document.getElementById('transf-est-item')?.value;
    const qtd = parseFloat(document.getElementById('transf-est-qtd')?.value || '0');
    const item = __estoque_itens_cache.find(i => i.id === itemId);
    if (!destinoId || !item || !(qtd > 0)) return;

    const saldoOrigem = Number(item.quantidade || 0);
    if (qtd > saldoOrigem) {
        mostrarMensagem(`Quantidade excede o saldo disponível (${saldoOrigem}).`, 'warning');
        return;
    }

    const empOrigem = __estoque_empresas.find(e => e.id === __estoque_empresa_ativa);
    const empDestino = __estoque_empresas.find(e => e.id === destinoId);
    const user = firebase.auth().currentUser;
    const userName = user ? (user.displayName || user.email) : 'Sistema';

    try {
        // 1. Baixa na origem
        await db.collection('estoque_itens').doc(itemId).update({
            quantidade: saldoOrigem - qtd,
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });
        await db.collection('estoque_movimentacoes').add({
            empresaId: __estoque_empresa_ativa,
            itemId,
            itemNome: item.nome,
            categoria: item.categoria || 'Outros',
            tipo: 'transferencia_saida',
            quantidade: qtd,
            custoUnitario: Number(item.custoUnitario || 0),
            observacao: `Transferência para ${empDestino?.nome || destinoId}`,
            usuario: userName,
            criadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });

        // 2. Entrada no destino (busca item igual por código ou nome)
        const destSnap = await db.collection('estoque_itens').where('empresaId', '==', destinoId).get();
        const destMatch = destSnap.docs.find(d => {
            const x = d.data();
            return (item.codigo && x.codigo === item.codigo) || String(x.nome || '').toLowerCase() === String(item.nome || '').toLowerCase();
        });

        let destItemId;
        if (destMatch) {
            destItemId = destMatch.id;
            const novoSaldoDest = Number(destMatch.data().quantidade || 0) + qtd;
            await db.collection('estoque_itens').doc(destItemId).update({
                quantidade: novoSaldoDest,
                atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
            });
            await sincronizarItemComEpiEstoque({ ...destMatch.data(), quantidade: novoSaldoDest }, destItemId);
        } else {
            const newItem = {
                empresaId: destinoId,
                codigo: item.codigo || '',
                nome: item.nome,
                categoria: item.categoria || 'Outros',
                unidade: item.unidade || 'UN',
                quantidade: qtd,
                estoqueMinimo: Number(item.estoqueMinimo || 5),
                custoUnitario: Number(item.custoUnitario || 0),
                ca: item.ca || '',
                validadeCa: item.validadeCa || '',
                criadoEm: firebase.firestore.FieldValue.serverTimestamp()
            };
            const ref = await db.collection('estoque_itens').add(newItem);
            destItemId = ref.id;
            await sincronizarItemComEpiEstoque(newItem, destItemId);
        }

        await db.collection('estoque_movimentacoes').add({
            empresaId: destinoId,
            itemId: destItemId,
            itemNome: item.nome,
            categoria: item.categoria || 'Outros',
            tipo: 'transferencia_entrada',
            quantidade: qtd,
            custoUnitario: Number(item.custoUnitario || 0),
            observacao: `Recebido de ${empOrigem?.nome || __estoque_empresa_ativa}`,
            usuario: userName,
            criadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });

        await sincronizarItemComEpiEstoque({ ...item, quantidade: saldoOrigem - qtd }, itemId);
        bootstrap.Modal.getInstance(document.getElementById('modalGenerico'))?.hide();
        mostrarMensagem('Transferência entre empresas concluída!', 'success');
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    } catch (err) {
        mostrarMensagem('Erro na transferência: ' + err.message, 'error');
    }
}

// -------------------------------------------------------------------------
// Importação de XML NF-e (Padrão SEFAZ)
// -------------------------------------------------------------------------
function limparPreviewXmlEstoque() {
    __estoque_xml_atual = null;
    const fileInp = document.getElementById('estoque-xml-file');
    if (fileInp) fileInp.value = '';
    document.getElementById('estoque-xml-cabecalho')?.classList.add('d-none');
    document.getElementById('estoque-xml-preview-container')?.classList.add('d-none');
    document.getElementById('btn-confirmar-xml-estoque')?.classList.add('d-none');
}

function getXmlTagText(parent, tagName) {
    if (!parent) return '';
    const el = parent.getElementsByTagName(tagName)[0];
    return el ? (el.textContent || '').trim() : '';
}

function lerArquivoXmlNfe(event) {
    const file = event.target?.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const xmlText = e.target.result;
            const parser = new DOMParser();
            const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
            if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
                mostrarMensagem('Arquivo XML inválido ou corrompido.', 'error');
                return;
            }

            const infNFe = xmlDoc.getElementsByTagName('infNFe')[0];
            const chaveNfe = infNFe ? (infNFe.getAttribute('Id') || '').replace(/^NFe/i, '') : (getXmlTagText(xmlDoc, 'chNFe') || `XML-${Date.now()}`);
            const ide = xmlDoc.getElementsByTagName('ide')[0];
            const emit = xmlDoc.getElementsByTagName('emit')[0];
            const nNF = getXmlTagText(ide, 'nNF') || 'S/N';
            const dhEmi = (getXmlTagText(ide, 'dhEmi') || getXmlTagText(ide, 'dEmi') || '').split('T')[0];
            const fornecedor = getXmlTagText(emit, 'xNome') || 'Fornecedor não identificado';
            const cnpjForn = getXmlTagText(emit, 'CNPJ') || '';

            const detNodes = Array.from(xmlDoc.getElementsByTagName('det'));
            if (detNodes.length === 0) {
                mostrarMensagem('Nenhum item (<det>) encontrado neste XML.', 'warning');
                return;
            }

            const catPadrao = document.getElementById('estoque-xml-categoria-padrao')?.value || 'Almoxarifado / Produção';
            const itens = detNodes.map((det, idx) => {
                const prod = det.getElementsByTagName('prod')[0];
                const codigo = getXmlTagText(prod, 'cProd');
                const nome = getXmlTagText(prod, 'xProd');
                const unidade = getXmlTagText(prod, 'uCom') || 'UN';
                const quantidade = parseFloat(getXmlTagText(prod, 'qCom') || '0') || 0;
                const custoUnitario = parseFloat(getXmlTagText(prod, 'vUnCom') || '0') || 0;
                const valorTotal = parseFloat(getXmlTagText(prod, 'vProd') || '0') || (quantidade * custoUnitario);
                const isProvavelEpi = /\b(epi|luva|bota|botina|capacete|oculos|óculos|protetor|mascara|máscara|avental|respirador|cinto)\b/i.test(nome);

                // Tenta sugerir vínculo com item existente da empresa
                const match = __estoque_itens_cache.find(x =>
                    (codigo && x.codigo === codigo) ||
                    String(x.nome || '').toLowerCase().trim() === nome.toLowerCase().trim()
                );

                return {
                    idx,
                    incluir: true,
                    codigo,
                    nome,
                    unidade,
                    quantidade,
                    custoUnitario,
                    valorTotal,
                    categoria: isProvavelEpi ? 'EPI' : catPadrao,
                    ca: match?.ca || '',
                    vincularItemId: match?.id || ''
                };
            });

            __estoque_xml_atual = { chaveNfe, nNF, dhEmi, fornecedor, cnpjForn, itens };
            renderizarPreviewXmlEstoque();
        } catch (err) {
            console.error('[Estoque XML] Erro:', err);
            mostrarMensagem('Falha ao processar XML: ' + err.message, 'error');
        }
    };
    reader.readAsText(file, 'UTF-8');
}

function renderizarPreviewXmlEstoque() {
    if (!__estoque_xml_atual) return;
    const { nNF, dhEmi, fornecedor, cnpjForn, chaveNfe, itens } = __estoque_xml_atual;

    const cab = document.getElementById('estoque-xml-cabecalho');
    const container = document.getElementById('estoque-xml-preview-container');
    const tbody = document.getElementById('estoque-xml-tbody');
    const btnConf = document.getElementById('btn-confirmar-xml-estoque');

    const totalNota = itens.reduce((acc, it) => acc + it.valorTotal, 0);
    if (cab) {
        cab.innerHTML = `
            <div class="d-flex flex-wrap justify-content-between gap-2">
                <span><strong>NF-e Nº:</strong> ${escapeHtmlEstoque(nNF)} (${escapeHtmlEstoque(dhEmi || '-')})</span>
                <span><strong>Fornecedor:</strong> ${escapeHtmlEstoque(fornecedor)} ${cnpjForn ? `(${escapeHtmlEstoque(cnpjForn)})` : ''}</span>
                <span><strong>Total Itens:</strong> ${itens.length} (${formatarMoedaEstoque(totalNota)})</span>
            </div>
            <div class="text-muted mt-1" style="font-size: 0.72rem;">Chave: <code>${escapeHtmlEstoque(chaveNfe)}</code></div>
        `;
        cab.classList.remove('d-none');
    }

    const opcoesExistentes = '<option value="">+ Criar novo item</option>' +
        __estoque_itens_cache.map(x => `<option value="${x.id}">${escapeHtmlEstoque(x.nome)}</option>`).join('');

    tbody.innerHTML = itens.map((it, idx) => `
        <tr>
            <td class="ps-2 text-center">
                <input type="checkbox" class="form-check-input xml-item-check" data-idx="${idx}" ${it.incluir ? 'checked' : ''}>
            </td>
            <td class="font-monospace small">${escapeHtmlEstoque(it.codigo)}</td>
            <td class="small fw-semibold">${escapeHtmlEstoque(it.nome)}</td>
            <td class="text-center small">${escapeHtmlEstoque(it.unidade)}</td>
            <td class="text-center fw-bold">${it.quantidade}</td>
            <td class="text-end small">${formatarMoedaEstoque(it.custoUnitario)}</td>
            <td>
                <select class="form-select form-select-sm xml-item-cat" data-idx="${idx}">
                    ${['EPI', 'Almoxarifado / Produção', 'Manutenção', 'Escritório / TI', 'Limpeza', 'Outros'].map(c =>
                        `<option value="${c}" ${c === it.categoria ? 'selected' : ''}>${c}</option>`
                    ).join('')}
                </select>
            </td>
            <td>
                <input type="text" class="form-control form-control-sm xml-item-ca" data-idx="${idx}" value="${escapeHtmlEstoque(it.ca)}" placeholder="CA">
            </td>
            <td>
                <select class="form-select form-select-sm xml-item-link" data-idx="${idx}">
                    ${opcoesExistentes.replace(`value="${it.vincularItemId}"`, `value="${it.vincularItemId}" selected`)}
                </select>
            </td>
        </tr>
    `).join('');

    container?.classList.remove('d-none');
    btnConf?.classList.remove('d-none');
}

function toggleTodosItensXml(checked) {
    document.querySelectorAll('.xml-item-check').forEach(cb => { cb.checked = checked; });
}

function aplicarCategoriaPadraoXml() {
    const cat = document.getElementById('estoque-xml-categoria-padrao')?.value;
    if (!cat) return;
    document.querySelectorAll('.xml-item-cat').forEach(sel => { sel.value = cat; });
}

async function confirmarImportacaoXmlEstoque() {
    if (!__estoque_xml_atual || !__estoque_empresa_ativa) return;

    const btn = document.getElementById('btn-confirmar-xml-estoque');
    const { chaveNfe, nNF, fornecedor, itens } = __estoque_xml_atual;

    // Verifica duplicidade de XML já importado para esta empresa
    const xmlDocId = `${__estoque_empresa_ativa}_${chaveNfe}`;
    const existingXml = await db.collection('estoque_xml_importados').doc(xmlDocId).get();
    if (existingXml.exists) {
        if (!confirm(`A NF-e Nº ${nNF} já foi importada anteriormente para esta empresa. Deseja importar novamente mesmo assim?`)) {
            return;
        }
    }

    const selecionados = [];
    document.querySelectorAll('.xml-item-check').forEach(cb => {
        if (!cb.checked) return;
        const idx = parseInt(cb.dataset.idx, 10);
        const base = itens[idx];
        if (!base) return;
        const cat = document.querySelector(`.xml-item-cat[data-idx="${idx}"]`)?.value || base.categoria;
        const ca = (document.querySelector(`.xml-item-ca[data-idx="${idx}"]`)?.value || '').trim();
        const vincularId = document.querySelector(`.xml-item-link[data-idx="${idx}"]`)?.value || '';
        selecionados.push({ ...base, categoria: cat, ca, vincularItemId: vincularId });
    });

    if (selecionados.length === 0) {
        mostrarMensagem('Selecione ao menos um item do XML para importar.', 'warning');
        return;
    }

    try {
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Importando...';
        }

        const user = firebase.auth().currentUser;
        const userName = user ? (user.displayName || user.email) : 'Sistema';

        for (const it of selecionados) {
            let itemId = it.vincularItemId;
            let itemFinalPayload;

            if (itemId) {
                const existente = __estoque_itens_cache.find(x => x.id === itemId);
                const novoSaldo = Number(existente?.quantidade || 0) + Number(it.quantidade || 0);
                itemFinalPayload = {
                    ...(existente || {}),
                    empresaId: __estoque_empresa_ativa,
                    quantidade: novoSaldo,
                    custoUnitario: it.custoUnitario || Number(existente?.custoUnitario || 0),
                    categoria: it.categoria,
                    ca: it.ca || existente?.ca || '',
                    atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
                };
                await db.collection('estoque_itens').doc(itemId).update({
                    quantidade: itemFinalPayload.quantidade,
                    custoUnitario: itemFinalPayload.custoUnitario,
                    categoria: itemFinalPayload.categoria,
                    ca: itemFinalPayload.ca,
                    atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
                });
            } else {
                itemFinalPayload = {
                    empresaId: __estoque_empresa_ativa,
                    codigo: it.codigo || `XML-${Date.now().toString().slice(-5)}`,
                    nome: it.nome,
                    categoria: it.categoria,
                    unidade: it.unidade || 'UN',
                    quantidade: Number(it.quantidade || 0),
                    estoqueMinimo: 5,
                    custoUnitario: Number(it.custoUnitario || 0),
                    ca: it.ca || '',
                    validadeCa: '',
                    criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
                    atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
                };
                const ref = await db.collection('estoque_itens').add(itemFinalPayload);
                itemId = ref.id;
            }

            await sincronizarItemComEpiEstoque(itemFinalPayload, itemId);

            await db.collection('estoque_movimentacoes').add({
                empresaId: __estoque_empresa_ativa,
                itemId,
                itemNome: it.nome,
                categoria: it.categoria,
                tipo: 'entrada_xml',
                quantidade: Number(it.quantidade || 0),
                custoUnitario: Number(it.custoUnitario || 0),
                numeroNfe: nNF,
                chaveNfe,
                observacao: `NF-e ${nNF} — ${fornecedor}`,
                usuario: userName,
                criadoEm: firebase.firestore.FieldValue.serverTimestamp()
            });
        }

        await db.collection('estoque_xml_importados').doc(xmlDocId).set({
            empresaId: __estoque_empresa_ativa,
            chaveNfe,
            numeroNfe: nNF,
            fornecedor,
            itensImportados: selecionados.length,
            usuario: userName,
            importadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });

        mostrarMensagem(`NF-e ${nNF} importada com sucesso (${selecionados.length} item(ns) lançados no estoque)!`, 'success');
        limparPreviewXmlEstoque();
        await carregarDadosEstoqueEmpresa(__estoque_empresa_ativa);
    } catch (err) {
        console.error('[Estoque XML] Erro na importação:', err);
        mostrarMensagem('Erro ao importar XML: ' + err.message, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-check-circle me-1"></i> Confirmar Entrada no Estoque';
        }
    }
}

function exportarEstoqueCSV() {
    if (__estoque_itens_cache.length === 0) {
        mostrarMensagem('Não há itens para exportar nesta empresa.', 'warning');
        return;
    }

    const emp = __estoque_empresas.find(e => e.id === __estoque_empresa_ativa);
    const empNome = emp ? (emp.nome || emp.razaoSocial || 'empresa') : 'empresa';
    const headers = ['Empresa', 'Codigo', 'Produto', 'Categoria', 'CA', 'Unidade', 'Saldo Atual', 'Estoque Minimo', 'Custo Unitario', 'Valor Total'];
    const linhas = [headers.join(';')];

    __estoque_itens_cache.forEach(i => {
        const qtd = Number(i.quantidade || 0);
        const custo = Number(i.custoUnitario || 0);
        linhas.push([
            `"${empNome.replace(/"/g, '""')}"`,
            `"${String(i.codigo || '').replace(/"/g, '""')}"`,
            `"${String(i.nome || '').replace(/"/g, '""')}"`,
            `"${String(i.categoria || '').replace(/"/g, '""')}"`,
            `"${String(i.ca || '')}"`,
            i.unidade || 'UN',
            qtd.toFixed(2).replace('.', ','),
            Number(i.estoqueMinimo || 0).toFixed(2).replace('.', ','),
            custo.toFixed(2).replace('.', ','),
            (qtd * custo).toFixed(2).replace('.', ',')
        ].join(';'));
    });

    const blob = new Blob(['\uFEFF' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `estoque_${empNome.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// Exportações globais
window.inicializarControleEstoque = inicializarControleEstoque;
window.aoMudarEmpresaEstoque = aoMudarEmpresaEstoque;
window.renderizarTabelaEstoque = renderizarTabelaEstoque;
window.renderizarMovimentacoesEstoque = renderizarMovimentacoesEstoque;
window.abrirModalNovoItemEstoque = abrirModalNovoItemEstoque;
window.abrirModalEditarItemEstoque = abrirModalEditarItemEstoque;
window.toggleCamposEpiModalEstoque = toggleCamposEpiModalEstoque;
window.salvarItemEstoque = salvarItemEstoque;
window.excluirItemEstoque = excluirItemEstoque;
window.abrirModalMovimentacaoEstoque = abrirModalMovimentacaoEstoque;
window.confirmarMovimentacaoManualEstoque = confirmarMovimentacaoManualEstoque;
window.abrirModalTransferenciaEstoque = abrirModalTransferenciaEstoque;
window.confirmarTransferenciaEstoque = confirmarTransferenciaEstoque;
window.lerArquivoXmlNfe = lerArquivoXmlNfe;
window.toggleTodosItensXml = toggleTodosItensXml;
window.aplicarCategoriaPadraoXml = aplicarCategoriaPadraoXml;
window.confirmarImportacaoXmlEstoque = confirmarImportacaoXmlEstoque;
window.importarEpisLegadosParaEmpresa = importarEpisLegadosParaEmpresa;
window.exportarEstoqueCSV = exportarEstoqueCSV;
