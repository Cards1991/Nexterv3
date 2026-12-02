// Gerenciamento de funcionários
let funcionarios = [];

// Função de inicialização
async function inicializarFuncionarios() {
    const filtroEmpresa = document.getElementById('filtro-empresa-funcionarios');
    if (filtroEmpresa && !filtroEmpresa.__bound) {
        filtroEmpresa.addEventListener('change', async () => {
            const selectSetor = document.getElementById('filtro-setor-funcionarios');
            if (selectSetor) selectSetor.value = "";
            await preencherFiltroSetorFuncionarios(filtroEmpresa.value, true);
            await carregarFuncionarios();
        });
        filtroEmpresa.__bound = true;
    }
    const filtroSetor = document.getElementById('filtro-setor-funcionarios');
    if (filtroSetor && !filtroSetor.__bound) {
        filtroSetor.addEventListener('change', carregarFuncionarios);
        filtroSetor.__bound = true;
    }
    const filtroNome = document.getElementById('filtro-nome-funcionarios');
    if (filtroNome && !filtroNome.__bound) {
        filtroNome.addEventListener('input', carregarFuncionarios);
        filtroNome.__bound = true;
    }
    const filtroSemSetor = document.getElementById('filtro-sem-setor-funcionarios');
    if (filtroSemSetor && !filtroSemSetor.__bound) {
        filtroSemSetor.addEventListener('change', carregarFuncionarios);
        filtroSemSetor.__bound = true;
    }
    const filtroInativos = document.getElementById('filtro-inativos-funcionarios');
    if (filtroInativos && !filtroInativos.__bound) {
        filtroInativos.addEventListener('change', carregarFuncionarios);
        filtroInativos.__bound = true;
    }



    await carregarFuncionarios();
}

// Carregar empresas para selects
async function carregarSelectEmpresas(selectId) {
    try {
        const select = document.getElementById(selectId);
        if (!select) return;

        select.innerHTML = '<option value="">Selecione uma empresa</option>';

        const empresasSnapshot = await db.collection('empresas')
            .orderBy('nome')
            .get();

        empresasSnapshot.forEach(doc => {
            const empresa = doc.data();
            const option = document.createElement('option');
            option.value = doc.id;
            option.textContent = empresa.nome;
            select.appendChild(option);
        });
    } catch (error) {
        console.error('Erro ao carregar empresas:', error);
    }
}

// Carregar líderes para selects
async function carregarSelectLideres(selectId, funcionarioIdExcluir = null) {
    try {
        const select = document.getElementById(selectId);
        if (!select) return;

        // Salvar valor atual se existir
        const valorAtual = select.value;

        select.innerHTML = '<option value="">Sem líder</option>';

        const funcionariosSnapshot = await db.collection('funcionarios')
            .where('status', '==', 'Ativo')
            .orderBy('nome')
            .get();

        funcionariosSnapshot.forEach(doc => {
            // Não incluir o próprio funcionário se estiver editando
            if (funcionarioIdExcluir && doc.id === funcionarioIdExcluir) {
                return;
            }

            const func = doc.data();
            const option = document.createElement('option');
            option.value = doc.id;
            option.textContent = func.nome;
            select.appendChild(option);
        });

        // Restaurar valor anterior se ainda existir
        if (valorAtual) {
            select.value = valorAtual;
        }
    } catch (error) {
        console.error('Erro ao carregar líderes:', error);
    }
}

// Carregar funcionários
async function carregarFuncionarios() {
    try {
        const tbody = document.getElementById('tabela-funcionarios');
        if (!tbody) return;

        // Reset check-all and bulk banner
        const checkAll = document.getElementById('check-all-funcionarios');
        if (checkAll) {
            checkAll.checked = false;
            checkAll.indeterminate = false;
        }
        const banner = document.getElementById('bulk-actions-banner');
        if (banner) {
            banner.classList.add('d-none');
            banner.classList.remove('d-flex');
        }

        tbody.innerHTML = '<tr><td colspan="10" class="text-center py-5 text-muted"><i class="fas fa-spinner fa-spin fa-2x mb-3 text-primary d-block"></i>Carregando...</td></tr>';

        const filtroEmpresaEl = document.getElementById('filtro-empresa-funcionarios');
        const filtroEmpresaId = filtroEmpresaEl ? filtroEmpresaEl.value : '';

        await preencherFiltroEmpresaFuncionarios();
        await preencherFiltroSetorFuncionarios(filtroEmpresaId);

        const funcionariosSnapshot = await db.collection('funcionarios')
            .orderBy('nome')
            .get();

        funcionarios = [];

        if (funcionariosSnapshot.empty) {
            tbody.innerHTML = '<tr><td colspan="10" class="text-center py-5 text-muted"><i class="fas fa-inbox fa-2x mb-3 d-block opacity-50"></i>Nenhum funcionário cadastrado.</td></tr>';
            return;
        }

        // Carregar empresas para mapeamento
        const empresasSnapshot = await db.collection('empresas').get();
        const empresasMap = {};
        empresasSnapshot.forEach(doc => {
            empresasMap[doc.id] = doc.data().nome;
        });

        // Popula o array de funcionários primeiro
        funcionarios = funcionariosSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        // Aplicar filtros
        const filtroNomeEl = document.getElementById('filtro-nome-funcionarios');
        const filtroNome = filtroNomeEl ? filtroNomeEl.value.toLowerCase() : '';
        
        const filtroSemSetorEl = document.getElementById('filtro-sem-setor-funcionarios');
        const filtroSemSetor = filtroSemSetorEl ? filtroSemSetorEl.checked : false;

        const filtroSetorEl = document.getElementById('filtro-setor-funcionarios');
        const filtroSetor = filtroSetorEl ? filtroSetorEl.value : '';

        const filtroInativosEl = document.getElementById('filtro-inativos-funcionarios');
        const filtroInativos = filtroInativosEl ? filtroInativosEl.checked : false;

        let funcionariosFiltrados = funcionarios;

        // Se "Mostrar Inativos" NÃO estiver marcado, filtramos removendo os inativos
        if (!filtroInativos) {
            funcionariosFiltrados = funcionariosFiltrados.filter(f => {
                const s = String(f.status || '').toUpperCase();
                return s !== 'INATIVO';
            });
        }

        if (filtroEmpresaId) {
            funcionariosFiltrados = funcionariosFiltrados.filter(f => f.empresaId === filtroEmpresaId);
        }
        if (filtroNome) {
            funcionariosFiltrados = funcionariosFiltrados.filter(f => f.nome.toLowerCase().includes(filtroNome));
        }
        if (filtroSemSetor) {
            funcionariosFiltrados = funcionariosFiltrados.filter(f => !f.setor || (typeof f.setor === 'string' && f.setor.trim() === ''));
        }
        if (filtroSetor) {
            funcionariosFiltrados = funcionariosFiltrados.filter(f => f.setor === filtroSetor);
        }

        // 📈 UPDATE LIVE DASHBOARD
        const totalFuncs = funcionariosFiltrados.length;
        const dashTotal = document.getElementById('dash-total-funcionarios');
        if (dashTotal) dashTotal.innerText = totalFuncs.toLocaleString();

        const totalAtivos = funcionariosFiltrados.filter(f => {
            const s = String(f.status || '').toUpperCase();
            return s === 'ATIVO' || s === '';
        }).length;
        const totalInativos = funcionariosFiltrados.filter(f => {
            const s = String(f.status || '').toUpperCase();
            return s === 'INATIVO';
        }).length;
        const dashAtivos = document.getElementById('dash-ativos-funcionarios');
        if (dashAtivos) dashAtivos.innerText = `${totalAtivos} Ativos`;
        const dashInativos = document.getElementById('dash-inativos-funcionarios');
        if (dashInativos) dashInativos.innerText = `${totalInativos} Inativos`;

        const idades = funcionariosFiltrados
            .map(f => {
                if (!f.dataNascimento) return null;
                const d = typeof f.dataNascimento.toDate === 'function' ? f.dataNascimento.toDate() : new Date(f.dataNascimento);
                return calcularIdade(d);
            })
            .filter(id => typeof id === 'number' && !isNaN(id));

        const mediaIdade = idades.length > 0 ? (idades.reduce((a, b) => a + b, 0) / idades.length).toFixed(1) : '0';
        const dashMediaIdade = document.getElementById('dash-media-idade');
        if (dashMediaIdade) dashMediaIdade.innerText = `${mediaIdade} anos`;

        const masc = funcionariosFiltrados.filter(f => {
            const s = String(f.sexo || '').toUpperCase();
            return s === 'MASCULINO' || s === 'M';
        }).length;
        const fem = funcionariosFiltrados.filter(f => {
            const s = String(f.sexo || '').toUpperCase();
            return s === 'FEMININO' || s === 'F';
        }).length;

        const dashMasc = document.getElementById('dash-genero-masc');
        if (dashMasc) dashMasc.innerHTML = `<i class="fas fa-mars me-1"></i>${masc} Masc.`;
        const dashFem = document.getElementById('dash-genero-fem');
        if (dashFem) dashFem.innerHTML = `<i class="fas fa-venus me-1"></i>${fem} Fem.`;

        // 🏷️ Terceirizados indicator
        const tiposTerc = ['PJ', 'Estágio', 'Temporário'];
        const totalTerc = funcionariosFiltrados.filter(f => tiposTerc.includes(f.tipoContrato)).length;
        const dashTerc = document.getElementById('dash-total-terceirizados');
        if (dashTerc) dashTerc.innerText = totalTerc.toLocaleString();
        const dashTercTipos = document.getElementById('dash-terceirizados-tipos');
        if (dashTercTipos) {
            const contagens = tiposTerc.map(t => {
                const n = funcionariosFiltrados.filter(f => f.tipoContrato === t).length;
                return n > 0 ? `${n} ${t}` : null;
            }).filter(Boolean);
            dashTercTipos.textContent = contagens.length > 0 ? contagens.join(' · ') : 'PJ / Estágio / Temp.';
        }

        if (funcionariosFiltrados.length === 0) {
            tbody.innerHTML = '<tr><td colspan="10" class="text-center py-5 text-muted"><i class="fas fa-inbox fa-2x mb-3 d-block opacity-50"></i>Nenhum funcionário encontrado para os filtros aplicados.</td></tr>';
            return;
        }

        tbody.innerHTML = '';
        for (const funcionario of funcionariosFiltrados) {
            const docId = funcionario.id;
            const status = funcionario.status || 'Ativo';
            const statusUpper = String(status).toUpperCase();
            const statusClass = statusUpper === 'INATIVO' ? 'bg-danger' : 'bg-success';

            const nomeEmpresa = empresasMap[funcionario.empresaId] || 'Empresa não encontrada';
            const tempoDeEmpresa = funcionario.dataAdmissao ? (typeof funcionario.dataAdmissao.toDate === 'function' ? calcularTempoDeEmpresa(funcionario.dataAdmissao.toDate()) : calcularTempoDeEmpresa(new Date(funcionario.dataAdmissao))) : 'N/A';
            const idade = funcionario.dataNascimento ? (typeof funcionario.dataNascimento.toDate === 'function' ? calcularIdade(funcionario.dataNascimento.toDate()) : calcularIdade(new Date(funcionario.dataNascimento))) : 'N/A';

            const row = document.createElement('tr');
            // ✅ SAFE ESCAPING for onclick strings
            const docIdEscaped = docId.replace(/'/g, "\\'");
            const nomeEscaped = funcionario.nome.replace(/'/g, "\\'").replace(/"/g, '\\"');

            // Generate clean initials for Avatar
            const iniciais = funcionario.nome.trim().split(' ').slice(0, 2).map(n => n[0]).join('').toUpperCase() || '?';
            const avatar = `<div class="d-flex align-items-center gap-3">
                <div class="avatar-placeholder">${iniciais}</div>
                <div>
                    <div class="fw-bold text-dark" style="font-size: 0.92rem;">${funcionario.nome}</div>
                    <div class="text-muted small" style="font-size: 0.75rem;">Mat: ${funcionario.matricula || 'N/A'}</div>
                </div>
            </div>`;

            const setorBadge = funcionario.setor
                ? `<span class="badge bg-light text-secondary border px-2 py-1" style="font-size:0.75rem;">${funcionario.setor}</span>`
                : `<span class="text-muted small"><em>Não definido</em></span>`;
            const cargoLabel = `<div class="fw-medium text-dark" style="font-size:0.85rem;">${funcionario.cargo || '--'}</div>`;

            // ── Tipo / Terceirizado badge ──────────────────────────
            const tipoContrato = funcionario.tipoContrato || 'CLT';
            let tipoBadge;
            if (tipoContrato === 'PJ') {
                tipoBadge = `<span class="badge-tipo-pj"><i class="fas fa-user-tie"></i> PJ</span>`;
            } else if (tipoContrato === 'Estágio') {
                tipoBadge = `<span class="badge-tipo-estagio"><i class="fas fa-graduation-cap"></i> Estágio</span>`;
            } else if (tipoContrato === 'Temporário') {
                tipoBadge = `<span class="badge-tipo-temp"><i class="fas fa-clock"></i> Temporário</span>`;
            } else {
                tipoBadge = `<span class="badge-tipo-clt"><i class="fas fa-id-card"></i> CLT</span>`;
            }

            row.innerHTML = `
                <td class="ps-4">${avatar}</td>
                <td><code class="text-secondary" style="font-size:0.8rem;">${funcionario.cpf || '--'}</code></td>
                <td><span class="fw-semibold text-secondary" style="font-size:0.85rem;">${nomeEmpresa}</span></td>
                <td>${setorBadge}</td>
                <td>${cargoLabel}</td>
                <td>${tipoBadge}</td>
                <td class="fw-semibold text-secondary" style="font-size:0.85rem;">${idade}</td>
                <td><small class="text-muted" style="font-size:0.8rem;">${tempoDeEmpresa}</small></td>
                <td><span class="badge-status badge ${statusClass}">${status}</span></td>
                <td class="pe-4">
                    <div class="d-flex justify-content-end gap-2">
                        <button class="btn btn-sm btn-outline-primary btn-action" onclick="editarFuncionario('${docIdEscaped}')" title="Editar Colaborador">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn btn-sm btn-outline-info btn-action" onclick="verDetalhesFuncionario('${docIdEscaped}')" title="Visualizar Detalhes">
                            <i class="fas fa-eye"></i>
                        </button>
                        <button class="btn btn-sm btn-outline-danger btn-action" onclick="excluirFuncionario('${docIdEscaped}', '${nomeEscaped}')" title="Excluir Colaborador">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(row);
        }
    } catch (error) {
        console.error('Erro ao carregar funcionários:', error);
        mostrarMensagem('Erro ao carregar funcionários', 'error');
    }
}

async function preencherFiltroEmpresaFuncionarios() {
    try {
        const select = document.getElementById('filtro-empresa-funcionarios');
        if (!select || select.options.length > 1) return; // Não recarrega se já estiver preenchido
        if (!select) {
            console.warn("Elemento 'filtro-empresa-funcionarios' não encontrado.");
            return;
        }

        // Sempre limpa as opções existentes e adiciona a opção padrão
        select.innerHTML = '<option value="">Filtrar por Empresa...</option>';

        const empresasSnapshot = await db.collection('empresas')
            .orderBy('nome')
            .get();

        empresasSnapshot.forEach(doc => {
            const empresa = doc.data();
            const option = document.createElement('option');
            option.value = doc.id;
            option.textContent = empresa.nome;
            select.appendChild(option);
        });
    } catch (error) {
        console.error('Erro ao preencher filtro de empresas:', error);
    }
}

async function preencherFiltroSetorFuncionarios(empresaId = '', force = false) {
    try {
        const select = document.getElementById('filtro-setor-funcionarios');
        if (!select) return;

        // Se não for forçado e já tiver opções (mais que a padrão), e a empresa não mudou, não recarrega
        if (!force && select.options.length > 1 && select.dataset.lastEmpresaId === empresaId) {
            return;
        }

        const valorAtual = select.value;
        select.innerHTML = '<option value="">Filtrar por Setor...</option>';

        let query = db.collection('setores');
        if (empresaId) {
            query = query.where('empresaId', '==', empresaId);
        }

        const snapshot = await query.get();
        const setoresSet = new Set();

        snapshot.forEach(doc => {
            const desc = doc.data().descricao;
            if (desc) setoresSet.add(desc);
        });

        const setoresOrdenados = Array.from(setoresSet).sort((a, b) => a.localeCompare(b));

        setoresOrdenados.forEach(setor => {
            const option = document.createElement('option');
            option.value = setor;
            option.textContent = setor;
            select.appendChild(option);
        });

        select.dataset.lastEmpresaId = empresaId;

        // Restaura valor anterior se ainda existir
        if (valorAtual && setoresSet.has(valorAtual)) {
            select.value = valorAtual;
        } else {
            select.value = "";
        }
    } catch (error) {
        console.error('Erro ao preencher filtro de setores:', error);
    }
}

// Salvar funcionário
async function salvarFuncionario() {
    try {
        const timestamp = firebase.firestore.FieldValue.serverTimestamp;
        const nome = document.getElementById('nome-funcionario').value;
        const matricula = document.getElementById('matricula-funcionario').value;
        const rhidPersonId = document.getElementById('rhid-funcionario')?.value || '';
        const cpf = document.getElementById('cpf-funcionario').value;
        const rg = document.getElementById('rg-funcionario').value;
        const email = document.getElementById('email-funcionario').value;
        const telefone = document.getElementById('telefone-funcionario').value;
        const sexo = document.getElementById('sexo-funcionario').value;
        const pis = document.getElementById('pis-funcionario')?.value || ''; 
        const controlePontoEletronico = document.getElementById('controle-ponto-eletronico-funcionario')?.checked || false;
        const isMecanico = document.getElementById('is-mecanico-funcionario')?.checked || false; // ✅ WHATSAPP FIX
        const dataNascimento = document.getElementById('nascimento-funcionario').value;

        const empresaId = document.getElementById('empresa-funcionario').value;
        const setor = document.getElementById('setor-funcionario').value;
        const cargo = document.getElementById('cargo-funcionario').value;
        const liderId = document.getElementById('lider-funcionario').value;
        const dataAdmissao = document.getElementById('admissao-funcionario').value;
        const salario = parseFloat(document.getElementById('salario-funcionario').value) || 0;
        const salarioPorFora = parseFloat(document.getElementById('salario-por-fora-funcionario').value) || 0;
        const jornada = document.getElementById('jornada-funcionario').value;
        const tipoContrato = document.getElementById('contrato-funcionario').value;
        const regimeTrabalho = document.getElementById('regime-funcionario').value;
        const condicao = document.getElementById('condicao-funcionario').value || 'Normal';

        if (condicao === 'Férias') {
            mostrarMensagem('O status "Férias" só pode ser gerenciado automaticamente através do módulo Cálculo de Férias.', 'warning');
            return;
        }

        const escolaridade = document.getElementById('escolaridade-funcionario').value;
        const idiomas = document.getElementById('idiomas-funcionario').value;
        const certificacoes = document.getElementById('certificacoes-funcionario').value;
        const cursos = document.getElementById('cursos-funcionario').value;

        const avaliacaoDesempenho = parseFloat(document.getElementById('desempenho-avaliacao').value) || null;
        const dataAvaliacao = document.getElementById('desempenho-data-avaliacao').value;
        const metas = document.getElementById('desempenho-metas').value;
        const feedback = document.getElementById('desempenho-feedback').value;

        const temPlanoSaude = document.getElementById('beneficio-plano-saude').checked;
        const temValeTransporte = document.getElementById('beneficio-vale-transporte').checked;
        const temValeAlimentacao = document.getElementById('beneficio-vale-alimentacao').checked;
        const temSeguroVida = document.getElementById('beneficio-seguro-vida').checked;
        const elegivelBonusProducao = document.getElementById('beneficio-bonus-producao').checked;
        const outrosBeneficios = document.getElementById('beneficio-outros').value;

        // Dados de Endereço
        const endereco = {
            cep: document.getElementById('endereco-cep').value,
            logradouro: document.getElementById('endereco-logradouro').value,
            numero: document.getElementById('endereco-numero').value,
            bairro: document.getElementById('endereco-bairro').value,
            cidade: document.getElementById('endereco-cidade').value,
            estado: document.getElementById('endereco-estado').value,
            latitude: document.getElementById('endereco-latitude').value,
            longitude: document.getElementById('endereco-longitude').value
        };

        if (!nome || !cpf || !empresaId || !setor || !cargo || !dataAdmissao || !dataNascimento || !sexo) {
            new bootstrap.Tab(document.getElementById('identificacao-tab')).show();
            mostrarMensagem('Preencha todos os campos obrigatórios nas abas.', 'warning');
            return;
        }

        // Validar CPF
        if (!validarCPF(cpf)) {
            mostrarMensagem('CPF inválido', 'warning');
            return;
        }

        // Verificar se já existe um colaborador ATIVO com este CPF
        // Colaboradores já desligados (Inativo / Demitido / Desligado) podem ser cadastrados novamente em um novo contrato
        const cpfLimpo = cpf.replace(/\D/g, '');
        const [snapFormatado, snapLimpo] = await Promise.all([
            db.collection('funcionarios').where('cpf', '==', cpf).get(),
            cpfLimpo !== cpf ? db.collection('funcionarios').where('cpf', '==', cpfLimpo).get() : Promise.resolve({ docs: [] })
        ]);

        const docsMesmoCpf = [...snapFormatado.docs, ...snapLimpo.docs];
        const possuiCadastroAtivo = docsMesmoCpf.some(doc => {
            const dados = doc.data() || {};
            const statusUpper = String(dados.status || 'Ativo').trim().toUpperCase();
            return statusUpper !== 'INATIVO' && statusUpper !== 'DEMITIDO' && statusUpper !== 'DESLIGADO';
        });

        if (possuiCadastroAtivo) {
            mostrarMensagem('Já existe um colaborador ATIVO cadastrado com este CPF', 'warning');
            return;
        }

        // Validar e converter data
        let dataAdmissaoValida;
        try {
            const [year, month, day] = dataAdmissao.split('-').map(Number);
            dataAdmissaoValida = new Date(year, month - 1, day);

            if (isNaN(dataAdmissaoValida.getTime())) {
                mostrarMensagem('Data de admissão inválida', 'warning');
                return;
            }
        } catch (error) {
            mostrarMensagem('Data de admissão inválida', 'warning');
            return;
        }

        // Geocodificação (se tiver endereço e não tiver coordenadas ou se for um novo cadastro)
        // Nota: geocodificarEndereco é global, vinda de mapaColaboradores.js
        if (endereco.logradouro && endereco.cidade && typeof geocodificarEndereco === 'function') {
            const coords = await geocodificarEndereco(endereco);
            if (coords) {
                endereco.latitude = coords.lat;
                endereco.longitude = coords.lng;
            }
        }

        const user = firebase.auth().currentUser;
        const funcionarioData = {
            nome: nome,
            matricula: matricula,
            rhidPersonId: rhidPersonId,
            cpf: cpf,
            rg: rg,
            email: email,
            telefone: telefone,
            sexo: sexo,
        pis: pis,
        controlePontoEletronico: controlePontoEletronico,
        isMecanico: isMecanico, // ✅ Mecânico para WhatsApp
        dataNascimento: new Date(dataNascimento.replace(/-/g, '\/')),

            empresaId: empresaId,
            setor: setor,
            cargo: cargo,
            liderId: liderId || null,
            dataAdmissao: dataAdmissaoValida,
            salario: salario,
            salarioPorFora: salarioPorFora,
            jornada: jornada,
            tipoContrato: tipoContrato,
            regimeTrabalho: regimeTrabalho,
            condicao: condicao,

            escolaridade: escolaridade,
            idiomas: idiomas,
            certificacoes: certificacoes,
            cursos: cursos,

            desempenho: {
                ultimaAvaliacao: avaliacaoDesempenho,
                dataUltimaAvaliacao: dataAvaliacao ? new Date(dataAvaliacao.replace(/-/g, '\/')) : null,
                metas: metas,
                feedbackPDI: feedback
            },

            beneficios: {
                planoSaude: temPlanoSaude,
                valeTransporte: temValeTransporte,
                valeAlimentacao: temValeAlimentacao,
                seguroVida: temSeguroVida,
                elegivelBonusProducao: elegivelBonusProducao,
                outros: outrosBeneficios
            },

            endereco: endereco,

            status: 'Ativo',
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            createdByUid: user ? user.uid : null
        };

        const docRef = await db.collection('funcionarios').add(funcionarioData);
        // Passa o ID do novo documento para a função de cálculo de custo
        await atualizarCustoTotal(docRef.id, salario, empresaId, salarioPorFora);

        const modal = bootstrap.Modal.getInstance(document.getElementById('funcionarioModal'));
        modal.hide();
        document.getElementById('form-funcionario').reset();

        carregarFuncionarios();
        mostrarMensagem('Funcionário cadastrado com sucesso!');
    } catch (error) {
        console.error('Erro ao salvar funcionário:', error);
        mostrarMensagem('Erro ao salvar funcionário', 'error');
    }
}

// Formatar CPF enquanto digita
function formatarCPF(campo) {
    let cpf = campo.value.replace(/\D/g, '');
    cpf = cpf.replace(/(\d{3})(\d)/, '$1.$2');
    cpf = cpf.replace(/(\d{3})(\d)/, '$1.$2');
    cpf = cpf.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
    campo.value = cpf;
}

// Formatar telefone enquanto digita
function formatarTelefone(campo) {
    let telefone = campo.value.replace(/\D/g, '');
    if (telefone.length <= 10) {
        telefone = telefone.replace(/(\d{2})(\d)/, '($1) $2');
        telefone = telefone.replace(/(\d{4})(\d)/, '$1-$2');
    } else {
        telefone = telefone.replace(/(\d{2})(\d)/, '($1) $2');
        telefone = telefone.replace(/(\d{5})(\d)/, '$1-$2');
    }
    campo.value = telefone;
}

// Validar CPF
function validarCPF(cpf) {
    cpf = cpf.replace(/[^\d]+/g, '');
    if (cpf === '') return false;

    // Elimina CPFs invalidos conhecidos
    if (cpf.length !== 11 ||
        cpf === "00000000000" ||
        cpf === "11111111111" ||
        cpf === "22222222222" ||
        cpf === "33333333333" ||
        cpf === "44444444444" ||
        cpf === "55555555555" ||
        cpf === "66666666666" ||
        cpf === "77777777777" ||
        cpf === "88888888888" ||
        cpf === "99999999999")
        return false;

    // Valida 1o digito
    let add = 0;
    for (let i = 0; i < 9; i++)
        add += parseInt(cpf.charAt(i)) * (10 - i);
    let rev = 11 - (add % 11);
    if (rev === 10 || rev === 11)
        rev = 0;
    if (rev !== parseInt(cpf.charAt(9)))
        return false;

    // Valida 2o digito
    add = 0;
    for (let i = 0; i < 10; i++)
        add += parseInt(cpf.charAt(i)) * (11 - i);
    rev = 11 - (add % 11);
    if (rev === 10 || rev === 11)
        rev = 0;
    if (rev !== parseInt(cpf.charAt(10)))
        return false;

    return true;
}

// Editar funcionário
async function editarFuncionario(funcionarioId) {
    try {
        const funcionarioDoc = await db.collection('funcionarios').doc(funcionarioId).get();
        if (!funcionarioDoc.exists) {
            mostrarMensagem('Funcionário não encontrado', 'error');
            return;
        }

        const funcionario = funcionarioDoc.data();

        // Preencher modal de edição
        const funcionarioModal = bootstrap.Modal.getOrCreateInstance(document.getElementById('funcionarioModal'));
        const salvarBtn = document.querySelector('#funcionarioModal .btn-primary');

        document.querySelector('#funcionarioModal .modal-title').textContent = 'Editar Funcionário';
        document.getElementById('nome-funcionario').value = funcionario.nome;
        document.getElementById('matricula-funcionario').value = funcionario.matricula || '';
        const rhidInput = document.getElementById('rhid-funcionario');
        if (rhidInput) rhidInput.value = funcionario.rhidPersonId || '';
        document.getElementById('cpf-funcionario').value = funcionario.cpf;
        document.getElementById('rg-funcionario').value = funcionario.rg || '';
        document.getElementById('email-funcionario').value = funcionario.email;
        document.getElementById('telefone-funcionario').value = funcionario.telefone || '';

        // Garantir que os campos PIS e Controle de Ponto existam antes de preencher
        try {
            if (!document.getElementById('pis-funcionario')) {
                const cpfInput = document.getElementById('cpf-funcionario');
                if (cpfInput) {
                    const pisHtml = `
                        <div class="col-md-6 mb-3">
                            <label for="pis-funcionario" class="form-label">PIS</label>
                            <input type="text" class="form-control" id="pis-funcionario" placeholder="Número do PIS">
                        </div>
                    `;
                    const controlePontoHtml = `
                        <div class="col-md-6 mb-3 form-check form-switch d-flex align-items-center">
                            <input class="form-check-input" type="checkbox" id="controle-ponto-eletronico-funcionario">
                            <label class="form-check-label ms-2" for="controle-ponto-eletronico-funcionario">Controle de Ponto Eletrônico</label>
                        </div>
                    `;
                    const cpfParent = cpfInput.closest('.row');
                    if (cpfParent) {
                        cpfParent.insertAdjacentHTML('beforeend', pisHtml);
                        cpfParent.insertAdjacentHTML('beforeend', controlePontoHtml);
                    }
                }
            }

            const pisEl = document.getElementById('pis-funcionario');
            if (pisEl) pisEl.value = funcionario.pis || '';

            const pontoEl = document.getElementById('controle-ponto-eletronico-funcionario');
            if (pontoEl) pontoEl.checked = funcionario.controlePontoEletronico || false;

            const mecanicoEl = document.getElementById('is-mecanico-funcionario');
            if (mecanicoEl) mecanicoEl.checked = funcionario.isMecanico || false; // ✅ WHATSAPP
            
        } catch (dynamicError) {
            console.warn('Erro ao criar elementos dinâmicos:', dynamicError);
        }
        document.getElementById('sexo-funcionario').value = funcionario.sexo || '';
        document.getElementById('nascimento-funcionario').value = funcionario.dataNascimento ? formatarDataParaInput(funcionario.dataNascimento) : '';

        document.getElementById('lider-funcionario').value = funcionario.liderId || '';
        document.getElementById('admissao-funcionario').value = funcionario.dataAdmissao ? formatarDataParaInput(funcionario.dataAdmissao) : '';
        document.getElementById('salario-funcionario').value = funcionario.salario || '';
        document.getElementById('salario-por-fora-funcionario').value = funcionario.salarioPorFora || '';
        document.getElementById('jornada-funcionario').value = funcionario.jornada || '';
        document.getElementById('contrato-funcionario').value = funcionario.tipoContrato || 'CLT';
        document.getElementById('regime-funcionario').value = funcionario.regimeTrabalho || 'Presencial';
        document.getElementById('condicao-funcionario').value = funcionario.condicao || 'Normal';

        document.getElementById('escolaridade-funcionario').value = funcionario.escolaridade || '';
        document.getElementById('idiomas-funcionario').value = funcionario.idiomas || '';
        document.getElementById('certificacoes-funcionario').value = funcionario.certificacoes || '';
        document.getElementById('cursos-funcionario').value = funcionario.cursos || '';

        document.getElementById('desempenho-avaliacao').value = funcionario.desempenho?.ultimaAvaliacao || '';
        document.getElementById('desempenho-data-avaliacao').value = funcionario.desempenho?.dataUltimaAvaliacao ? formatarDataParaInput(funcionario.desempenho.dataUltimaAvaliacao) : '';
        document.getElementById('desempenho-metas').value = funcionario.desempenho?.metas || '';
        document.getElementById('desempenho-feedback').value = funcionario.desempenho?.feedbackPDI || '';

        document.getElementById('beneficio-plano-saude').checked = funcionario.beneficios?.planoSaude || false;
        document.getElementById('beneficio-vale-transporte').checked = funcionario.beneficios?.valeTransporte || false;
        document.getElementById('beneficio-vale-alimentacao').checked = funcionario.beneficios?.valeAlimentacao || false;
        document.getElementById('beneficio-seguro-vida').checked = funcionario.beneficios?.seguroVida || false;
        document.getElementById('beneficio-bonus-producao').checked = funcionario.beneficios?.elegivelBonusProducao || false;
        document.getElementById('beneficio-outros').value = funcionario.beneficios?.outros || '';

        // Preencher Endereço
        document.getElementById('endereco-cep').value = funcionario.endereco?.cep || '';
        document.getElementById('endereco-logradouro').value = funcionario.endereco?.logradouro || '';
        document.getElementById('endereco-numero').value = funcionario.endereco?.numero || '';
        document.getElementById('endereco-bairro').value = funcionario.endereco?.bairro || '';
        document.getElementById('endereco-cidade').value = funcionario.endereco?.cidade || '';
        document.getElementById('endereco-estado').value = funcionario.endereco?.estado || '';
        document.getElementById('endereco-latitude').value = funcionario.endereco?.latitude || '';
        document.getElementById('endereco-longitude').value = funcionario.endereco?.longitude || '';

        // Status Biometria
        const statusBio = document.getElementById('status-biometria');
        if (statusBio) {
            statusBio.className = funcionario.biometriaAtiva ? 'ms-2 badge bg-success' : 'ms-2 badge bg-secondary';
            statusBio.textContent = funcionario.biometriaAtiva ? 'Biometria Cadastrada' : 'Não cadastrada';

            // Botão de Cadastro de Biometria (Injeção Dinâmica)
            let btnBio = document.getElementById('btn-cadastrar-biometria');
            if (!btnBio) {
                btnBio = document.createElement('button');
                btnBio.id = 'btn-cadastrar-biometria';
                btnBio.type = 'button';
                // Insere logo após o badge de status
                statusBio.parentNode.insertBefore(btnBio, statusBio.nextSibling);
            }
            btnBio.style.display = 'inline-block'; // Garante que esteja visível
            btnBio.className = funcionario.biometriaAtiva ? 'btn btn-sm btn-outline-warning ms-2' : 'btn btn-sm btn-outline-dark ms-2';
            btnBio.innerHTML = `<i class="fas fa-fingerprint"></i> ${funcionario.biometriaAtiva ? 'Recadastrar' : 'Cadastrar'} Digital`;
            // Atualizado para abrir o novo modal de seleção de dedo
            btnBio.onclick = function () {
                if (typeof abrirModalSelecaoDedo === 'function') {
                    abrirModalSelecaoDedo();
                } else {
                    console.error("Função abrirModalSelecaoDedo não encontrada.");
                }
            };
        }

        // Carregar e selecionar empresa e setor
        const empresaSelect = document.getElementById('empresa-funcionario');
        await carregarSelectEmpresas('empresa-funcionario'); // Garante que as empresas estão carregadas

        // Carregar líderes excluindo o próprio funcionário
        if (document.getElementById('lider-funcionario')) {
            await carregarSelectLideres('lider-funcionario', funcionarioId);
        }

        empresaSelect.value = funcionario.empresaId;

        // Carrega setores e funções e depois seleciona os valores corretos
        await carregarSetoresPorEmpresa(funcionario.empresaId, 'setor-funcionario');
        await carregarFuncoesPorEmpresa(funcionario.empresaId, 'cargo-funcionario');

        // Define Setor (com fallback se não existir na lista)
        const setorSelect = document.getElementById('setor-funcionario');
        if (setorSelect) {
            setorSelect.value = funcionario.setor;
            // Se o valor não foi selecionado (não existe na lista), adiciona manualmente
            if (funcionario.setor && setorSelect.value !== funcionario.setor) {
                const option = document.createElement('option');
                option.value = funcionario.setor;
                option.textContent = funcionario.setor;
                option.selected = true;
                setorSelect.appendChild(option);
            }
        }

        // Define Cargo (com fallback se não existir na lista)
        const cargoSelect = document.getElementById('cargo-funcionario');
        if (cargoSelect) {
            cargoSelect.value = funcionario.cargo;
            if (funcionario.cargo && cargoSelect.value !== funcionario.cargo) {
                const option = document.createElement('option');
                option.value = funcionario.cargo;
                option.textContent = funcionario.cargo;
                option.selected = true;
                cargoSelect.appendChild(option);
            }
        }

        funcionarioModal.show();
        
        carregarMBTIFuncionario(funcionarioId);
        carregarHistoricoTeorema(funcionarioId, funcionario.importadoTeorema);

        // Armazena o ID no formulário para uso na biometria
        const form = document.getElementById('form-funcionario');
        if (form) form.dataset.funcionarioId = funcionarioId;

        // Preenche o campo oculto para o novo modal de biometria
        const hiddenIdInput = document.getElementById('funcionario-id');
        if (hiddenIdInput) {
            hiddenIdInput.value = funcionarioId;
        }

        salvarBtn.textContent = 'Atualizar Funcionário';
        salvarBtn.onclick = function () { atualizarFuncionario(funcionarioId); };

    } catch (error) {
        console.error('Erro ao editar funcionário:', error);
        mostrarMensagem('Erro ao carregar dados do funcionário', 'error');
    }
}

// Atualizar funcionário
async function atualizarFuncionario(funcionarioId) {
    try {
        const timestamp = firebase.firestore.FieldValue.serverTimestamp;
        const nome = document.getElementById('nome-funcionario').value;
        const matricula = document.getElementById('matricula-funcionario').value;
        const rhidPersonId = document.getElementById('rhid-funcionario')?.value || '';
        const cpf = document.getElementById('cpf-funcionario').value;
        const rg = document.getElementById('rg-funcionario').value;
        const email = document.getElementById('email-funcionario').value;
        const telefone = document.getElementById('telefone-funcionario').value;
        const sexo = document.getElementById('sexo-funcionario').value;
        const pis = document.getElementById('pis-funcionario')?.value || '';
        const controlePontoEletronico = document.getElementById('controle-ponto-eletronico-funcionario')?.checked || false;
        const isMecanico = document.getElementById('is-mecanico-funcionario')?.checked || false; // ✅ WHATSAPP
        const dataNascimento = document.getElementById('nascimento-funcionario').value;

        const empresaId = document.getElementById('empresa-funcionario').value;
        const setor = document.getElementById('setor-funcionario').value;
        const cargo = document.getElementById('cargo-funcionario').value;
        const liderId = document.getElementById('lider-funcionario').value;
        const dataAdmissao = document.getElementById('admissao-funcionario').value;
        const salario = parseFloat(document.getElementById('salario-funcionario').value) || 0;
        const salarioPorFora = parseFloat(document.getElementById('salario-por-fora-funcionario').value) || 0;
        const jornada = document.getElementById('jornada-funcionario').value;
        const tipoContrato = document.getElementById('contrato-funcionario').value;
        const regimeTrabalho = document.getElementById('regime-funcionario').value;
        const condicao = document.getElementById('condicao-funcionario').value || 'Normal';

        const funcionarioDoc = await db.collection('funcionarios').doc(funcionarioId).get();
        if (funcionarioDoc.exists) {
            const condicaoOriginal = funcionarioDoc.data().condicao || 'Normal';
            if (condicao === 'Férias' && condicaoOriginal !== 'Férias') {
                mostrarMensagem('O status "Férias" não pode ser selecionado manualmente. Use o módulo Cálculo de Férias.', 'warning');
                return;
            }
        }

        const escolaridade = document.getElementById('escolaridade-funcionario').value;
        const idiomas = document.getElementById('idiomas-funcionario').value;
        const certificacoes = document.getElementById('certificacoes-funcionario').value;
        const cursos = document.getElementById('cursos-funcionario').value;

        const avaliacaoDesempenho = parseFloat(document.getElementById('desempenho-avaliacao').value) || null;
        const dataAvaliacao = document.getElementById('desempenho-data-avaliacao').value;
        const metas = document.getElementById('desempenho-metas').value;
        const feedback = document.getElementById('desempenho-feedback').value;

        const temPlanoSaude = document.getElementById('beneficio-plano-saude').checked;
        const temValeTransporte = document.getElementById('beneficio-vale-transporte').checked;
        const temValeAlimentacao = document.getElementById('beneficio-vale-alimentacao').checked;
        const temSeguroVida = document.getElementById('beneficio-seguro-vida').checked;
        const elegivelBonusProducao = document.getElementById('beneficio-bonus-producao').checked;
        const outrosBeneficios = document.getElementById('beneficio-outros').value;

        // Dados de Endereço
        const endereco = {
            cep: document.getElementById('endereco-cep').value,
            logradouro: document.getElementById('endereco-logradouro').value,
            numero: document.getElementById('endereco-numero').value,
            bairro: document.getElementById('endereco-bairro').value,
            cidade: document.getElementById('endereco-cidade').value,
            estado: document.getElementById('endereco-estado').value,
            latitude: document.getElementById('endereco-latitude').value,
            longitude: document.getElementById('endereco-longitude').value
        };

        if (!nome || !cpf || !empresaId || !setor || !cargo || !dataAdmissao || !dataNascimento || !sexo) {
            // Navega para a primeira aba se houver erro de validação
            new bootstrap.Tab(document.getElementById('identificacao-tab')).show();
            mostrarMensagem('Preencha todos os campos obrigatórios nas abas.', 'warning');
            return;
        }

        // Validar e converter data
        let dataAdmissaoValida;
        try {
            const [year, month, day] = dataAdmissao.split('-').map(Number);
            dataAdmissaoValida = new Date(year, month - 1, day);

            if (isNaN(dataAdmissaoValida.getTime())) {
                mostrarMensagem('Data de admissão inválida', 'warning');
                return;
            }
        } catch (error) {
            mostrarMensagem('Data de admissão inválida', 'warning');
            return;
        }

        // Geocodificação na edição
        if (endereco.logradouro && endereco.cidade && typeof geocodificarEndereco === 'function') {
            const coords = await geocodificarEndereco(endereco);
            if (coords) {
                endereco.latitude = coords.lat;
                endereco.longitude = coords.lng;
            }
        }

        const user = firebase.auth().currentUser;
        const updateData = {
            nome: nome,
            matricula: matricula,
            rhidPersonId: rhidPersonId,
            cpf: cpf,
            rg: rg,
            email: email,
            telefone: telefone,
            sexo: sexo,
            pis: pis,
            controlePontoEletronico: controlePontoEletronico,
            isMecanico: isMecanico, // ✅ Mecânico para WhatsApp
            dataNascimento: new Date(dataNascimento.replace(/-/g, '\/')),

            empresaId: empresaId,
            setor: setor,
            cargo: cargo,
            liderId: liderId || null,
            dataAdmissao: dataAdmissaoValida,
            salario: salario,
            salarioPorFora: salarioPorFora,
            jornada: jornada,
            tipoContrato: tipoContrato,
            regimeTrabalho: regimeTrabalho,
            condicao: condicao,

            escolaridade: escolaridade,
            idiomas: idiomas,
            certificacoes: certificacoes,
            cursos: cursos,

            desempenho: {
                ultimaAvaliacao: avaliacaoDesempenho,
                dataUltimaAvaliacao: dataAvaliacao ? new Date(dataAvaliacao.replace(/-/g, '\/')) : null,
                metas: metas,
                feedbackPDI: feedback
            },

            beneficios: {
                planoSaude: temPlanoSaude,
                valeTransporte: temValeTransporte,
                valeAlimentacao: temValeAlimentacao,
                seguroVida: temSeguroVida,
                elegivelBonusProducao: elegivelBonusProducao,
                outros: outrosBeneficios
            },

            endereco: endereco,

            updatedAt: timestamp(),
            updatedByUid: user ? user.uid : null
        };

        await db.collection('funcionarios').doc(funcionarioId).update(updateData);

        await atualizarCustoTotal(funcionarioId, salario, empresaId, salarioPorFora);

        // Resetar e fechar o modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('funcionarioModal'));
        modal.hide();
        document.getElementById('form-funcionario').reset();

        const salvarBtn = document.querySelector('#funcionarioModal .btn-primary');
        salvarBtn.textContent = 'Salvar Funcionário';
        salvarBtn.onclick = salvarFuncionario;

        carregarFuncionarios();
        mostrarMensagem('Funcionário atualizado com sucesso!');
    } catch (error) {
        console.error('Erro ao atualizar funcionário:', error);
        mostrarMensagem('Erro ao atualizar funcionário', 'error');
    }
}

async function atualizarCustoTotal(funcionarioId, salario, empresaId, salarioPorFora = 0) {
    try {
        let custoValeRefeicao = 0;

        // Busca dados do funcionário para verificar benefícios
        const funcionarioDoc = await db.collection('funcionarios').doc(funcionarioId).get();

        if (funcionarioDoc.exists && funcionarioDoc.data().beneficios?.valeAlimentacao === true) {
            custoValeRefeicao = 260.00;
        }

        // Busca dados da empresa para verificar se tem patronal e cont terceiros
        const empresaDoc = await db.collection('empresas').doc(empresaId).get();
        let hasPatronal = false; // padrão: não tem
        let hasContTerceiros = false; // padrão: não tem

        if (empresaDoc.exists) {
            const empresa = empresaDoc.data();
            hasPatronal = empresa.hasPatronal === true; // só se explicitamente true
            hasContTerceiros = empresa.hasContTerceiros === true; // só se explicitamente true
        }

        // Cálculo dos custos padrão para todas as empresas
        const fgts = salario * 0.08; // FGTS: 8%
        const sindicato = salario * 0.008; // Sindicato: 0,8%

        // Provisão de Férias
        const provisaoFerias = salario / 12;
        const tercoFerias = provisaoFerias / 3; // Terço de Férias
        const fgtsFerias = provisaoFerias * 0.08; // FGTS s/ Prov. Férias

        // Provisão 13º
        const provisao13 = salario / 12;
        const fgts13 = provisao13 * 0.08; // Provisão de FGTS s/ 13º

        // Novos custos: Patronal e Contribuições Terceiros (condicionais por empresa)
        let patronalSalario = 0;
        let patronalFerias = 0;
        let patronal13 = 0;
        let contTerceirosSalario = 0;
        let contTerceirosFerias = 0;
        let contTerceiros13 = 0;

        if (hasPatronal) {
            patronalSalario = salario * 0.20; // Patronal s/ salario: 20%
            patronalFerias = provisaoFerias * 0.20; // Patronal s/ férias: 20%
            patronal13 = provisao13 * 0.20; // Patronal s/13º: 20%
        }

        if (hasContTerceiros) {
            contTerceirosSalario = salario * 0.0764; // Cont Terceiros s/ salario: 7,64%
            contTerceirosFerias = provisaoFerias * 0.0764; // Cont Terceiros s/ férias: 7,64%
            contTerceiros13 = provisao13 * 0.0764; // Cont Terceiros s/13º: 7,64%
        }

        // Soma de todos os custos adicionais
        const totalAdicionais = fgts + sindicato + provisaoFerias + tercoFerias + fgtsFerias + provisao13 + fgts13 + patronalSalario + patronalFerias + patronal13 + contTerceirosSalario + contTerceirosFerias + contTerceiros13;

        // Custo Total = Salário + Custos Adicionais + Benefícios + Salário Por Fora
        const custoTotal = salario + totalAdicionais + custoValeRefeicao + salarioPorFora;

        await db.collection('funcionarios').doc(funcionarioId).update({
            custoTotal: parseFloat(custoTotal.toFixed(2))
        });

        // Recarregar a lista de funcionários para exibir o custo atualizado
        await carregarFuncionarios();

    } catch (error) {
        console.error("Erro ao calcular ou salvar custo total:", error);
    }
}

// Excluir funcionário
async function excluirFuncionario(funcionarioId, nomeFuncionario) {
    if (!confirm(`Tem certeza que deseja excluir o funcionário "${nomeFuncionario}"? Esta ação não pode ser desfeita.`)) {
        return;
    }

    try {
        // Verificar se existem movimentações vinculadas a este funcionário
        const movimentacoesSnapshot = await db.collection('movimentacoes')
            .where('funcionarioId', '==', funcionarioId)
            .limit(1)
            .get();

        if (!movimentacoesSnapshot.empty) {
            mostrarMensagem('Não é possível excluir um funcionário que já possui movimentações (admissão/demissão) registradas.', 'warning');
            return;
        }

        // Se não houver movimentações, pode excluir
        await db.collection('funcionarios').doc(funcionarioId).delete();

        mostrarMensagem('Funcionário excluído com sucesso!');
        await carregarFuncionarios(); // Recarrega a lista
    } catch (error) {
        console.error('Erro ao excluir funcionário:', error);
        mostrarMensagem('Erro ao excluir funcionário.', 'error');
    }
}

// Ver detalhes do funcionário
async function verDetalhesFuncionario(funcionarioId) {
    try {
        const funcionarioDoc = await db.collection('funcionarios').doc(funcionarioId).get();
        if (!funcionarioDoc.exists) {
            mostrarMensagem('Funcionário não encontrado', 'error');
            return;
        }
        const funcionario = funcionarioDoc.data();

        const movimentacoesSnapshot = await db.collection('movimentacoes')
            .where('funcionarioId', '==', funcionarioId)
            .orderBy('data', 'desc')
            .get();

        // Alterado para evitar erro de índice composto no Firestore (ordenação em memória)
        const atestadosSnapshot = await db.collection('atestados')
            .where('funcionarioId', '==', funcionarioId)
            .get();

        const atestadosOrdenados = atestadosSnapshot.docs.map(doc => doc.data()).sort((a, b) => {
            const dateA = a.data_atestado?.toDate ? a.data_atestado.toDate() : new Date(a.data_atestado);
            const dateB = b.data_atestado?.toDate ? b.data_atestado.toDate() : new Date(b.data_atestado);
            return dateB - dateA;
        });

        let historicoHTML = '<h6>Histórico de Movimentações:</h6>';
        if (movimentacoesSnapshot.empty) {
            historicoHTML += '<p class="text-muted">Nenhuma movimentação registrada</p>';
        } else {
            historicoHTML += '<ul class="list-group">';
            movimentacoesSnapshot.forEach(doc => {
                const mov = doc.data();
                const dataObj = mov.data?.toDate ? mov.data.toDate() : mov.data;
                historicoHTML += `
                    <li class="list-group-item">
                        <strong>${mov.tipo === 'admissao' ? 'Admissão' : 'Demissão'}</strong> - ${formatarData(dataObj)}<br>
                        <small>Motivo: ${mov.motivo}</small>
                    </li>
                `;
            });
            historicoHTML += '</ul>';
        }

        // Histórico de Movimentações - Removido conforme solicitação
        // Histórico de Alterações de Função - Removido conforme solicitação
        // Histórico de Aumentos - Removido conforme solicitação
        // Histórico de Atestados - Removido conforme solicitação

        // Buscar a última avaliação de desempenho
        const avaliacoesSnap = await db.collection('avaliacoes_colaboradores')
            .where('funcionarioId', '==', funcionarioId)
            .orderBy('dataAvaliacao', 'desc')
            .limit(1)
            .get();

        let ultimaAvaliacao = null;
        let dataUltimaAvaliacao = null;
        if (!avaliacoesSnap.empty) {
            const avaliacao = avaliacoesSnap.docs[0].data();
            ultimaAvaliacao = avaliacao.nota;
            dataUltimaAvaliacao = avaliacao.dataAvaliacao.toDate();
        }

        // Carregar nome da empresa
        let nomeEmpresa = 'Empresa não encontrada';
        if (funcionario.empresaId) {
            const empresaDoc = await db.collection('empresas').doc(funcionario.empresaId).get();
            if (empresaDoc.exists) {
                nomeEmpresa = empresaDoc.data().nome;
            }
        }

        const status = funcionario.status || 'Ativo';
        const statusClass = status === 'Inativo' ? 'bg-danger' : 'bg-success';

        const idade = funcionario.dataNascimento ? calcularIdade(funcionario.dataNascimento.toDate()) : 'N/A';

        const detalhesHTML = `
            <style>
                .detail-item { margin-bottom: 1rem; }
                .detail-label { font-size: 0.8rem; color: #6c757d; font-weight: 600; display: block; margin-bottom: 0.25rem; }
                .detail-value { font-size: 1rem; display: flex; align-items: center; gap: 0.5rem; }
                .detail-value .fas { color: #0d6efd; }
            </style>
            
            <h5 class="section-title mt-2">Dados Pessoais</h5>
            <div class="row">
                <div class="col-md-6 detail-item"><div class="detail-label">CPF</div><div class="detail-value"><i class="fas fa-id-card"></i> ${funcionario.cpf}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Idade</div><div class="detail-value"><i class="fas fa-birthday-cake"></i> ${idade}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">E-mail</div><div class="detail-value"><i class="fas fa-envelope"></i> ${funcionario.email || 'Não informado'}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Telefone</div><div class="detail-value"><i class="fas fa-phone"></i> ${funcionario.telefone || 'Não informado'}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Sexo</div><div class="detail-value"><i class="fas fa-venus-mars"></i> ${funcionario.sexo || 'Não informado'}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">PIS</div><div class="detail-value"><i class="fas fa-id-badge"></i> ${funcionario.pis || 'Não informado'}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Controle de Ponto Eletrônico</div><div class="detail-value"><i class="fas fa-clock"></i> ${funcionario.controlePontoEletronico ? 'Sim' : 'Não'}</div></div>
            </div>

            <h5 class="section-title mt-3">Dados Profissionais</h5>
            <div class="row">
                <div class="col-md-6 detail-item"><div class="detail-label">Empresa</div><div class="detail-value"><i class="fas fa-building"></i> ${nomeEmpresa}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Setor</div><div class="detail-value"><i class="fas fa-sitemap"></i> ${funcionario.setor}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Cargo</div><div class="detail-value"><i class="fas fa-user-tie"></i> ${funcionario.cargo}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Data de Admissão</div><div class="detail-value"><i class="fas fa-calendar-alt"></i> ${funcionario.dataAdmissao ? formatarData(funcionario.dataAdmissao.toDate()) : 'N/A'}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Salário</div><div class="detail-value"><i class="fas fa-dollar-sign"></i> ${funcionario.salario ? 'R$ ' + funcionario.salario.toFixed(2) : 'Não informado'}</div></div>
                <div class="col-md-6 detail-item"><div class="detail-label">Custo Total (Estimado)</div><div class="detail-value"><i class="fas fa-calculator"></i> ${funcionario.custoTotal ? 'R$ ' + funcionario.custoTotal.toFixed(2) : 'Não calculado'}</div></div>
            </div>

            <h5 class="section-title mt-3">Desempenho</h5>
            <div class="row">
                <div class="col-md-6 detail-item">
                    <div class="detail-label">Última Avaliação</div>
                    <div class="detail-value"><i class="fas fa-star"></i> ${ultimaAvaliacao ? ultimaAvaliacao.toFixed(1) + ' / 5' : 'N/A'}</div>
                </div>
                <div class="col-md-6 detail-item">
                    <div class="detail-label">Data da Avaliação</div>
                    <div class="detail-value"><i class="fas fa-calendar-check"></i> ${dataUltimaAvaliacao ? formatarData(dataUltimaAvaliacao) : 'N/A'}</div>
                </div>
            </div>

            <div class="mt-4">${historicoHTML}</div>
        `;

        const modalId = `detalhes-modal-${funcionarioId}`;
        const modalDiv = document.createElement('div');
        modalDiv.className = 'modal fade';
        modalDiv.id = modalId;

        modalDiv.innerHTML = `
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header">
                        <div>
                            <h5 class="modal-title mb-0">${funcionario.nome}</h5>
                            <span class="badge ${statusClass}">${status}</span>
                        </div>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">${detalhesHTML}</div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-success" onclick="abrirModalAumento('${funcionarioId}', '${funcionario.nome}', '${modalId}')">
                            <i class="fas fa-dollar-sign"></i> Aumentar Salário
                        </button>
                        <button type="button" class="btn btn-info" onclick="atualizarCustoTotal('${funcionarioId}', ${funcionario.salario || 0}, '${funcionario.empresaId}', ${funcionario.salarioPorFora || 0})">
                            <i class="fas fa-calculator"></i> Reprocessar Custo
                        </button>
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Fechar</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modalDiv);
        const modal = new bootstrap.Modal(modalDiv);
        modal.show();
        modalDiv.addEventListener('hidden.bs.modal', function () {
            document.body.removeChild(modalDiv);
        });
    } catch (error) {
        console.error('Erro ao carregar detalhes do funcionário:', error);
        mostrarMensagem('Erro ao carregar detalhes', 'error');
    }
}

// Carregar setores baseado na empresa selecionada
async function carregarSetoresPorEmpresa(empresaId, selectId, setorSelecionado = null) {
    const select = document.getElementById(selectId);
    if (!select) return;

    if (!empresaId) {
        select.innerHTML = '<option value="">Selecione a empresa primeiro</option>';
        return;
    }

    select.innerHTML = '<option value="">Carregando...</option>';

    try {
        // CORREÇÃO: Removido orderBy('descricao') para evitar erro de índice composto. Ordenação feita em memória.
        const setoresSnapshot = await db.collection('setores').get();

        if (setoresSnapshot.empty) {
            select.innerHTML = '<option value="">Nenhum setor cadastrado</option>';
            return;
        }

        select.innerHTML = '<option value="">Selecione...</option>';

        const setoresDocs = setoresSnapshot.docs.sort((a, b) => {
            const descA = a.data().descricao || '';
            const descB = b.data().descricao || '';
            return descA.localeCompare(descB);
        });

        setoresDocs.forEach(doc => {
            const setor = doc.data().descricao;
            const option = document.createElement('option');
            option.value = setor;
            option.textContent = setor;
            if (setorSelecionado && setorSelecionado === setor) {
                option.selected = true;
            }
            select.appendChild(option);
        });

    } catch (error) {
        console.error("Erro ao carregar setores:", error);
        select.innerHTML = '<option value="">Erro ao carregar</option>';
    }
}

// Removido versão duplicada de carregarFuncoesPorEmpresa

// Carregar funcionários ativos para selects
async function carregarSelectFuncionariosAtivos(selectId, incluirInativos = false) {
    try {
        const select = document.getElementById(selectId);
        if (!select) return;

        select.innerHTML = '<option value="">Selecione um funcionário</option>';

        const funcionariosSnapshot = await db.collection('funcionarios').orderBy('nome').get();

        for (const doc of funcionariosSnapshot.docs) {
            const func = doc.data();
            const option = document.createElement('option');
            option.value = doc.id;
            option.textContent = func.nome;

            // CORREÇÃO: Lógica de filtro ajustada para ser mais genérica e funcional
            if (incluirInativos) { // Se for para incluir inativos, adiciona todos
                select.appendChild(option);
            } else { // Lógica padrão
                if (selectId === 'funcionario-admissao' && func.status === 'Inativo') {
                    select.appendChild(option);
                } else if (selectId !== 'funcionario-admissao' && func.status === 'Ativo') {
                    // Para todos os outros casos (demissão, epi, sumidos, etc.), adiciona apenas os ativos.
                    select.appendChild(option);
                }
            }
        }
    } catch (error) {
        console.error('Erro ao carregar funcionários para select:', error);
    }
}

function carregarSelectsMovimentacao() {
    carregarSelectFuncionariosAtivos('funcionario-admissao');
    carregarSelectFuncionariosAtivos('funcionario-demissao');
}

function calcularTempoDeEmpresa(dataAdmissao) {
    if (!dataAdmissao || isNaN(new Date(dataAdmissao))) {
        return 'N/A';
    }

    const hoje = new Date();
    let anos = hoje.getFullYear() - dataAdmissao.getFullYear();
    let meses = hoje.getMonth() - dataAdmissao.getMonth();
    let dias = hoje.getDate() - dataAdmissao.getDate();

    if (dias < 0) {
        meses--;
        dias += new Date(hoje.getFullYear(), hoje.getMonth(), 0).getDate();
    }
    if (meses < 0) {
        anos--;
        meses += 12;
    }
    return `${anos > 0 ? anos + (anos > 1 ? ' anos, ' : ' ano, ') : ''}${meses > 0 ? meses + (meses > 1 ? ' meses' : ' mês') : (anos > 0 ? '' : dias + ' dias')}`;
}

function calcularIdade(dataNascimento) {
    if (!dataNascimento || isNaN(new Date(dataNascimento))) {
        return 'N/A';
    }
    const hoje = new Date();
    const nascimento = new Date(dataNascimento);
    let idade = hoje.getFullYear() - nascimento.getFullYear();
    const m = hoje.getMonth() - nascimento.getMonth();
    if (m < 0 || (m === 0 && hoje.getDate() < nascimento.getDate())) {
        idade--;
    }
    return idade;
}

/**
 * Formata a quantidade de um atestado para exibição.
 * Se o tipo for 'horas', converte o valor (que pode ser decimal) para formato HH:mm.
 * Se o tipo for 'dias', exibe o número de dias.
 * @param {object} atestado - O objeto do atestado do Firestore.
 * @returns {string} A quantidade formatada.
 */
function formatarAtestadoQuantidade(atestado) {
    if (!atestado || atestado.quantidade === undefined || atestado.quantidade === null) {
        return 'N/A';
    }

    const quantidade = parseFloat(atestado.quantidade);

    if (atestado.tipo === 'horas') {
        const totalHoursDecimal = quantidade;
        const hours = Math.floor(totalHoursDecimal);
        const minutes = Math.round((totalHoursDecimal - hours) * 60);

        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} horas`;
    } else { // Assumes 'dias' or default
        return `${quantidade} dia(s)`;
    }
}

// Carregar funções baseado na empresa selecionada
async function carregarFuncoesPorEmpresa(empresaId, selectId, funcaoSelecionada = null) {
    const select = document.getElementById(selectId);
    if (!select) return;

    if (!empresaId) {
        select.innerHTML = '<option value="">Selecione a empresa primeiro</option>';
        return;
    }

    select.innerHTML = '<option value="">Carregando...</option>';
    select.disabled = true;

    try {
        const funcoesSnapshot = await db.collection('funcoes').get();

        if (funcoesSnapshot.empty) {
            select.innerHTML = '<option value="">Nenhuma função cadastrada</option>';
            return;
        }

        const funcoesList = [];
        window.todasAsFuncoesGlobais = {}; // Cache global para autopreenchimento
        
        funcoesSnapshot.forEach(doc => {
            const data = doc.data();
            funcoesList.push(data.nome);
            window.todasAsFuncoesGlobais[data.nome] = data;
        });

        // Ordenar as funções por nome em ordem alfabética
        funcoesList.sort((a, b) => a.localeCompare(b));

        select.innerHTML = '<option value="">Selecione...</option>';
        
        // Adiciona a funçãoSelecionada caso ela não esteja mais na lista (foi excluída)
        if (funcaoSelecionada && !funcoesList.includes(funcaoSelecionada)) {
            const optionFallback = document.createElement('option');
            optionFallback.value = funcaoSelecionada;
            optionFallback.textContent = funcaoSelecionada + ' (Inativo/Excluído)';
            optionFallback.selected = true;
            select.appendChild(optionFallback);
        }

        funcoesList.forEach(funcaoNome => {
            const option = document.createElement('option');
            option.value = funcaoNome;
            option.textContent = funcaoNome;
            if (funcaoSelecionada && funcaoSelecionada === funcaoNome) {
                option.selected = true;
            }
            select.appendChild(option);
        });
        select.disabled = false;

    } catch (error) {
        console.error("Erro ao carregar funções:", error);
        select.innerHTML = '<option value="">Erro ao carregar</option>';
    }
}

// Inicializar eventos do modal de funcionário
function inicializarModalFuncionario() {
    const empresaSelect = document.getElementById('empresa-funcionario');
    const setorSelect = document.getElementById('setor-funcionario');

    if (empresaSelect && !empresaSelect.dataset.listenerAttached) {
        empresaSelect.addEventListener('change', function () {
            carregarSetoresPorEmpresa(this.value, 'setor-funcionario');
            carregarFuncoesPorEmpresa(this.value, 'cargo-funcionario');
        });
        empresaSelect.dataset.listenerAttached = 'true';
    }
    
    // Delegação de eventos para preenchimento de salário (modal é dinâmico)
    if (!document.body.dataset.listenerCargoAttached) {
        document.body.addEventListener('change', function (e) {
            if (e.target && e.target.id === 'cargo-funcionario') {
                const cargoNome = e.target.value;
                const configSalarial = window.todasAsFuncoesGlobais ? window.todasAsFuncoesGlobais[cargoNome] : null;
                
                if (configSalarial && configSalarial.inicial) {
                    const elSalario = document.getElementById('salario-funcionario');
                    const elBonus = document.getElementById('salario-por-fora-funcionario');
                    
                    // Função auxiliar para animar e preencher
                    const preencherAnimado = (el, valor) => {
                        if (!el) return;
                        el.value = valor;
                        el.style.transition = 'all 0.3s ease';
                        el.style.backgroundColor = '#d1e7dd'; // verde claro
                        el.style.color = '#0f5132';
                        el.style.fontWeight = 'bold';
                        
                        // Adicionar ícone de check temporário se possível
                        setTimeout(() => {
                            el.style.backgroundColor = '';
                            el.style.color = '';
                            el.style.fontWeight = '';
                        }, 1500);
                    };

                    if (elSalario) preencherAnimado(elSalario, parseFloat(configSalarial.inicial).toFixed(2));
                    if (elBonus) preencherAnimado(elBonus, parseFloat(configSalarial.bonus || 0).toFixed(2));
                    
                    // Toast de aviso
                    if (window.mostrarToast) {
                        mostrarToast('Salário Atualizado', `Valores para ${cargoNome} preenchidos pela matriz salarial.`, 'success');
                    }
                }
            }
        });
        document.body.dataset.listenerCargoAttached = 'true';
    }

    if (setorSelect && !setorSelect.dataset.listenerAttached) {
        setorSelect.addEventListener('change', async function () {
            const setorDesc = this.value;
            const empresaId = document.getElementById('empresa-funcionario').value;
            const liderSelect = document.getElementById('lider-funcionario');

            if (!setorDesc || !empresaId || !liderSelect) return;

            try {
                const setorSnap = await db.collection('setores')
                    .where('empresaId', '==', empresaId)
                    .where('descricao', '==', setorDesc)
                    .limit(1).get();

                if (!setorSnap.empty) {
                    const setorData = setorSnap.docs[0].data();
                    liderSelect.value = setorData.gerenteId || '';
                }
            } catch (error) {
                console.error("Erro ao buscar líder do setor:", error);
            }
        });
        setorSelect.dataset.listenerAttached = 'true';
    }

    // Formatar CPF e telefone enquanto digita
    const cpfInput = document.getElementById('cpf-funcionario');
    const telefoneInput = document.getElementById('telefone-funcionario');

    if (cpfInput) {
        cpfInput.addEventListener('input', function () {
            formatarCPF(this);
        });
    }

    if (telefoneInput) {
        telefoneInput.addEventListener('input', function () {
            formatarTelefone(this);
        });
    }
}

// Inicializar quando o DOM estiver carregado
document.addEventListener('DOMContentLoaded', function () {
    try {
        inicializarModalFuncionario();

        // Carregar empresas
        if (document.getElementById('empresa-funcionario')) {
            carregarSelectEmpresas('empresa-funcionario');
        }

        // Carregar líderes
        if (document.getElementById('lider-funcionario')) {
            carregarSelectLideres('lider-funcionario');
        }
    } catch (error) {
        console.error('Erro na inicialização:', error);
    }
});

// Adicionar os novos campos ao modal de funcionário (assumindo que o HTML do modal está em outro lugar)
// Este trecho de código adiciona os campos dinamicamente ao DOM quando o modal é aberto.
document.addEventListener('DOMContentLoaded', function () {
    const funcionarioModal = document.getElementById('funcionarioModal');
    if (funcionarioModal) {
        funcionarioModal.addEventListener('show.bs.modal', function () {
            const identificacaoTabContent = document.getElementById('identificacao'); // Assumindo que existe uma tab com id 'identificacao'
            if (identificacaoTabContent && !document.getElementById('pis-funcionario')) { // Verifica se os campos já não foram adicionados
                const cpfInput = document.getElementById('cpf-funcionario'); // Encontra um ponto de referência
                if (cpfInput) {
                    const pisHtml = `
                        <div class="col-md-6 mb-3">
                            <label for="pis-funcionario" class="form-label">PIS</label>
                            <input type="text" class="form-control" id="pis-funcionario" placeholder="Número do PIS">
                        </div>
                    `;
                    const controlePontoHtml = `
                        <div class="col-md-6 mb-3 form-check form-switch d-flex align-items-center">
                            <input class="form-check-input" type="checkbox" id="controle-ponto-eletronico-funcionario">
                            <label class="form-check-label ms-2" for="controle-ponto-eletronico-funcionario">Controle de Ponto Eletrônico</label>
                        </div>
                    `;
                    // Insere após o campo de CPF, dentro da mesma linha ou em uma nova
                    const cpfParent = cpfInput.closest('.row');
                    if (cpfParent) {
                        cpfParent.insertAdjacentHTML('beforeend', pisHtml);
                        cpfParent.insertAdjacentHTML('beforeend', controlePontoHtml);
                    } else {
                        identificacaoTabContent.insertAdjacentHTML('beforeend', `<div class="row">${pisHtml}${controlePontoHtml}</div>`);
                    }
                }
            }
        });
    }
});

/**
 * Exporta um arquivo CSV com os cabeçalhos para servir de modelo.
 */
function exportarModeloCSV() {
    const headers = [
        "Nome Completo", "CPF", "PIS", "Data de Nascimento (YYYY-MM-DD)", "Sexo", "Email", "Telefone",
        "Nome da Empresa", "Setor", "Cargo", "Salário", "Data de Admissão (YYYY-MM-DD)"
    ];
    const exemplo = [
        '"João da Silva"', "537.418.338-49", "12345678901", "1990-05-20", "Masculino", "joao@email.com", "(11) 99999-9999",
        "Empresa Exemplo", "TI", "Desenvolvedor", "5000.00", "2024-01-15"
    ];
    const exemplo2 = [
        '"Maria Santos"', "842.765.908-52", "10987654321", "1992-08-10", "Feminino", "maria@email.com", "(11) 88888-8888",
        "Empresa Exemplo", "RH", "Analista", "4500.00", "2024-01-10"
    ];
    const exemplo3 = [
        '"CHARLES AUGUSTO RIBEIRO DOS SANTOS"', "081.946.399-05", "12035669865", "1991-10-17", "Masculino", "charles.santos17101991@gmail.com", "(42)991190590",
        "Calcados Crival Ltda", "RH", "Gerente De RH", "5600.00", "2022-01-10"
    ];

    const csvContent = "data:text/csv;charset=utf-8," +
        headers.join(",") + "\n" +
        exemplo.join(",") + "\n" +
        exemplo2.join(",") + "\n" +
        exemplo3.join(",");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "modelo_funcionarios.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    mostrarMensagem("Modelo CSV exportado com sucesso!", "success");
}

/**
 * Processa o arquivo CSV selecionado pelo usuário para importar funcionários.
 */
async function processarArquivoCSV() {
    const fileInput = document.getElementById('csv-file-input');
    const btnImportar = document.getElementById('btn-iniciar-importacao');
    const resultadoDiv = document.getElementById('importacao-resultado');
    const resumoDiv = document.getElementById('importacao-resumo');
    const errosLista = document.getElementById('importacao-erros-lista');

    if (fileInput.files.length === 0) {
        mostrarMensagem("Por favor, selecione um arquivo CSV.", "warning");
        return;
    }

    btnImportar.disabled = true;
    btnImportar.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Importando...';
    resultadoDiv.style.display = 'block';
    resumoDiv.innerHTML = '';
    errosLista.innerHTML = '';

    const file = fileInput.files[0];
    const reader = new FileReader();

    Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        encoding: "UTF-8", // Especifica a codificação
        complete: async function (results) {
            const data = results.data;

            if (data.length === 0) {
                resumoDiv.innerHTML = `<div class="alert alert-danger">O arquivo CSV está vazio ou em formato inválido.</div>`;
                btnImportar.disabled = false;
                btnImportar.innerHTML = 'Iniciar Importação';
                return;
            }

            let sucessoCount = 0;
            let erroCount = 0;
            const erros = [];

            // Cache de empresas e CPFs para otimizar a validação
            const empresasSnap = await db.collection('empresas').get();
            const empresasMap = new Map(empresasSnap.docs.map(doc => [doc.data().nome.toLowerCase(), { id: doc.id, setores: doc.data().setores || [], funcoes: doc.data().funcoes || [] }]));

            const funcionariosSnap = await db.collection('funcionarios').get();
            // Considera apenas CPFs de colaboradores ATIVOS para permitir novo contrato de ex-colaboradores desligados
            const cpfsExistentes = new Set(
                funcionariosSnap.docs
                    .filter(doc => {
                        const statusUpper = String(doc.data().status || 'Ativo').trim().toUpperCase();
                        return statusUpper !== 'INATIVO' && statusUpper !== 'DEMITIDO' && statusUpper !== 'DESLIGADO';
                    })
                    .map(doc => String(doc.data().cpf || '').replace(/\D/g, ''))
                    .filter(Boolean)
            );

            for (const [index, row] of data.entries()) {
                const linhaNum = index + 2; // +1 para o índice base 1, +1 para o cabeçalho

                const funcionario = {
                    nome: row['Nome Completo']?.trim(),
                    cpf: row['CPF']?.trim().replace(/\D/g, ''),
                    dataNascimento: row['Data de Nascimento (YYYY-MM-DD)']?.trim(),
                    sexo: row['Sexo']?.trim(),
                    email: row['Email']?.trim(),
                    telefone: row['Telefone']?.trim(),
                    empresaNome: row['Nome da Empresa']?.trim(),
                    setor: row['Setor']?.trim(),
                    cargo: row['Cargo']?.trim(),
                    salario: parseFloat(row['Salário']?.trim().replace(',', '.')) || 0,
                    dataAdmissao: row['Data de Admissão (YYYY-MM-DD)']?.trim()
                };

                let erroMsg = '';

                // Validar campos obrigatórios
                if (!funcionario.nome) erroMsg = 'O campo "Nome Completo" é obrigatório.';
                else if (!funcionario.cpf) erroMsg = 'O campo "CPF" é obrigatório.';
                else if (!funcionario.dataNascimento) erroMsg = 'O campo "Data de Nascimento" é obrigatório.';
                else if (!funcionario.sexo) erroMsg = 'O campo "Sexo" é obrigatório.';
                else if (!funcionario.empresaNome) erroMsg = 'O campo "Nome da Empresa" é obrigatório.';
                else if (!funcionario.setor) erroMsg = 'O campo "Setor" é obrigatório.';
                else if (!funcionario.cargo) erroMsg = 'O campo "Cargo" é obrigatório.';
                else if (!funcionario.dataAdmissao) erroMsg = 'O campo "Data de Admissão" é obrigatório.';

                if (!erroMsg && !validarCPF(funcionario.cpf)) {
                    erroMsg = `CPF inválido: ${funcionario.cpf}`;
                } else if (!erroMsg && cpfsExistentes.has(funcionario.cpf)) {
                    erroMsg = `CPF já cadastrado como colaborador ATIVO no sistema: ${funcionario.cpf}`;
                } else if (!erroMsg && !empresasMap.has(funcionario.empresaNome.toLowerCase())) {
                    erroMsg = `Empresa '${funcionario.empresaNome}' não encontrada.`;
                }

                // Validar e converter datas
                let dataAdmissaoValida = null;
                let dataNascimentoValida = null;

                const validarFormatoData = (dataStr, nomeCampo) => {
                    if (!dataStr) return { data: null, erro: `O campo "${nomeCampo}" é obrigatório.` };
                    try {
                        let dataValida;
                        const dataLimpa = dataStr.replace(/['"]/g, '').trim();
                        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
                        if (!dateRegex.test(dataLimpa)) {
                            return { data: null, erro: `Formato de data inválido para "${nomeCampo}": ${dataLimpa}. Use YYYY-MM-DD.` };
                        }

                        const [year, month, day] = dataLimpa.split('-').map(Number);
                        dataValida = new Date(year, month - 1, day);

                        if (isNaN(dataValida.getTime())) {
                            return { data: null, erro: `Data inválida para "${nomeCampo}": ${dataLimpa}` };
                        }
                        return { data: dataValida, erro: null };
                    } catch (e) {
                        return { data: null, erro: `Erro ao processar data para "${nomeCampo}": ${dataStr}` };
                    }
                };

                if (!erroMsg) {
                    const resultadoAdmissao = validarFormatoData(funcionario.dataAdmissao, 'Data de Admissão');
                    if (resultadoAdmissao.erro) {
                        erroMsg = resultadoAdmissao.erro;
                    } else {
                        dataAdmissaoValida = resultadoAdmissao.data;
                    }
                }

                if (!erroMsg) {
                    const resultadoNascimento = validarFormatoData(funcionario.dataNascimento, 'Data de Nascimento');
                    if (resultadoNascimento.erro) {
                        erroMsg = resultadoNascimento.erro;
                    } else {
                        dataNascimentoValida = resultadoNascimento.data;
                    }
                }

                if (erroMsg) {
                    erroCount++;
                    erros.push(`<li class="list-group-item list-group-item-danger">Linha ${linhaNum} (${funcionario.nome || 'Sem nome'}): ${erroMsg}</li>`);
                } else {
                    try {
                        const empresaData = empresasMap.get(funcionario.empresaNome.toLowerCase());
                        const novoFuncionario = {
                            nome: funcionario.nome,
                            cpf: funcionario.cpf,
                            email: funcionario.email,
                            telefone: funcionario.telefone,
                            empresaId: empresaData.id,
                            sexo: funcionario.sexo,
                            dataNascimento: dataNascimentoValida,
                            setor: funcionario.setor,
                            cargo: funcionario.cargo,
                            salario: funcionario.salario,
                            dataAdmissao: dataAdmissaoValida,
                            status: 'Ativo',
                            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                            createdByUid: firebase.auth().currentUser?.uid
                        };

                        await db.collection('funcionarios').add(novoFuncionario);
                        cpfsExistentes.add(novoFuncionario.cpf);
                        sucessoCount++;
                    } catch (dbError) {
                        console.error(`Erro detalhado ao salvar linha ${linhaNum}:`, dbError);
                        erroCount++;
                        erros.push(`<li class="list-group-item list-group-item-danger">Linha ${linhaNum} (${funcionario.nome}): Erro ao salvar no banco de dados: ${dbError.message}</li>`);
                    }
                }
            }

            resumoDiv.innerHTML = `<div class="alert alert-info">Importação concluída! Sucesso: ${sucessoCount}, Falhas: ${erroCount}.</div>`;
            errosLista.innerHTML = erros.join('');
            btnImportar.disabled = false;
            btnImportar.innerHTML = 'Iniciar Importação';
            carregarFuncionarios();
        }
    });

    reader.onerror = function () {
        resumoDiv.innerHTML = `<div class="alert alert-danger">Erro ao ler o arquivo.</div>`;
        btnImportar.disabled = false;
        btnImportar.innerHTML = 'Iniciar Importação';
    };

    reader.readAsText(file, 'UTF-8');
}

// Funções auxiliares para formatação de data
function formatarDataParaInput(data) {
    if (!data) return '';
    const dateObj = data.toDate ? data.toDate() : new Date(data);
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatarData(data) {
    if (!data) return 'N/A';
    const dateObj = data.toDate ? data.toDate() : new Date(data);
    return dateObj.toLocaleDateString('pt-BR');
}

// Funções para Aumento Salarial

function abrirModalAumento(funcionarioId, nomeFuncionario, detalhesModalId) {
    const detalhesModalEl = document.getElementById(detalhesModalId);
    const modalAumentoEl = document.getElementById('aumentoSalarioModal');
    const modalAumento = bootstrap.Modal.getOrCreateInstance(modalAumentoEl);

    // Função para abrir o modal de aumento
    const showAumentoModal = () => {
        document.getElementById('form-aumento-salario').reset();
        document.getElementById('aumento-funcionario-id').value = funcionarioId;
        document.getElementById('aumento-funcionario-nome').value = nomeFuncionario;
        document.getElementById('aumento-data').valueAsDate = new Date();
        modalAumento.show();
    };

    // Adiciona um listener para abrir o segundo modal APÓS o primeiro ser completamente fechado
    detalhesModalEl.addEventListener('hidden.bs.modal', showAumentoModal, { once: true });

    // Inicia o processo de fechar o primeiro modal
    bootstrap.Modal.getInstance(detalhesModalEl).hide();
}

async function salvarAumentoSalario() {
    const funcionarioId = document.getElementById('aumento-funcionario-id').value;
    const valorAumento = parseFloat(document.getElementById('aumento-valor').value);
    const dataAumento = document.getElementById('aumento-data').value;
    const motivoAumento = document.getElementById('aumento-motivo').value;
    const assinatura = document.getElementById('aumento-assinatura').value;
    const tipoAumento = document.querySelector('input[name="tipo-aumento"]:checked').value;

    if (!funcionarioId || !valorAumento || !dataAumento || !motivoAumento || !assinatura) {
        mostrarMensagem("Preencha todos os campos para registrar o aumento.", "warning");
        return;
    }

    try {
        const funcRef = db.collection('funcionarios').doc(funcionarioId);
        const funcDoc = await funcRef.get();
        if (!funcDoc.exists) {
            mostrarMensagem("Funcionário não encontrado.", "error");
            return;
        }

        const dadosFuncionario = funcDoc.data();
        let novoSalario = dadosFuncionario.salario || 0;
        let novoSalarioPorFora = dadosFuncionario.salarioPorFora || 0;

        if (tipoAumento === 'folha') {
            novoSalario += valorAumento;
        } else {
            novoSalarioPorFora += valorAumento;
        }

        const registroAumento = {
            data: new Date(dataAumento.replace(/-/g, '\/')),
            valor: valorAumento,
            motivo: motivoAumento,
            assinatura: assinatura,
            tipo: tipoAumento, // 'folha' ou 'por_fora'
            salarioAnterior: dadosFuncionario.salario || 0,
            salarioPorForaAnterior: dadosFuncionario.salarioPorFora || 0,
            novoSalario: novoSalario
        };

        await funcRef.update({
            salario: novoSalario,
            salarioPorFora: novoSalarioPorFora,
            historicoAumentos: firebase.firestore.FieldValue.arrayUnion(registroAumento)
        });

        await atualizarCustoTotal(funcionarioId, novoSalario, dadosFuncionario.empresaId, novoSalarioPorFora);

        bootstrap.Modal.getInstance(document.getElementById('aumentoSalarioModal')).hide();
        mostrarMensagem("Aumento salarial registrado e aplicado com sucesso!", "success");
        await carregarFuncionarios();

    } catch (error) {
        console.error("Erro ao salvar aumento salarial:", error);
        mostrarMensagem("Falha ao registrar o aumento.", "error");
    }
}

async function imprimirAumentoSalario() {
    const funcionarioId = document.getElementById('aumento-funcionario-id').value;
    const nomeFuncionario = document.getElementById('aumento-funcionario-nome').value;
    const valorAumento = parseFloat(document.getElementById('aumento-valor').value) || 0;
    const dataAumento = document.getElementById('aumento-data').value;
    const motivoAumento = document.getElementById('aumento-motivo').value;
    const assinatura = document.getElementById('aumento-assinatura').value;
    const tipoAumento = document.querySelector('input[name="tipo-aumento"]:checked').value;

    const dataFormatada = new Date(dataAumento).toLocaleDateString('pt-BR');
    const hojeFormatado = new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    const tipoTexto = tipoAumento === 'folha' ? 'Salário em Folha' : 'Bônus';

    const conteudo = `
        <html>
        <head>
            <title>Autorização de Aumento Salarial</title>
            <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0-alpha1/dist/css/bootstrap.min.css" rel="stylesheet">
            <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css">
            <style>
                body { font-family: 'Segoe UI', system-ui, sans-serif; padding: 2rem; }
                .termo-container { max-width: 800px; margin: auto; border: 1px solid #dee2e6; padding: 2.5rem; border-radius: 15px; }
                .termo-header { text-align: center; border-bottom: 2px solid #0d6efd; padding-bottom: 1rem; margin-bottom: 2rem; }
                .termo-header h2 { font-weight: 700; color: #0d6efd; }
                .termo-body p { font-size: 1.1rem; line-height: 1.8; text-align: justify; }
                .assinatura { margin-top: 80px; text-align: center; }
            </style>
        </head>
        <body>
            <div class="termo-container">
                <div class="termo-header">
                    <h2><i class="fas fa-award"></i> AUTORIZAÇÃO DE AUMENTO SALARIAL</h2>
                </div>
                <div class="termo-body">
                    <p>Eu, <strong>${assinatura}</strong>, na qualidade de diretor(a), autorizo a alteração salarial para o(a) colaborador(a) <strong>${nomeFuncionario}</strong>, conforme os detalhes abaixo:</p>
                    <p><strong>Tipo de Aumento:</strong> ${tipoTexto}<br>
                       <strong>Valor do Aumento:</strong> R$ ${valorAumento.toFixed(2)}<br>
                       <strong>Motivo:</strong> ${motivoAumento}
                    </p>
                    <p style="text-align: right; margin-top: 40px;">${hojeFormatado}.</p>
                </div>
                <div class="assinatura">
                    <p>_________________________________________</p>
                    <p><strong>${assinatura}</strong><br>Diretor(a)</p>
                </div>
                 <div class="assinatura">
                    <p>_________________________________________</p>
                    <p><strong>${nomeFuncionario}</strong><br>Colaborador(a)</p>
                </div>
            </div>
        </body>
        </html>
    `;

    openPrintWindow(conteudo, { autoPrint: true, name: '_blank' });
}

async function visualizarTermoAumento(funcionarioId, historicoIndex) {
    try {
        const funcDoc = await db.collection('funcionarios').doc(funcionarioId).get();
        if (!funcDoc.exists) {
            mostrarMensagem("Funcionário não encontrado.", "error");
            return;
        }

        const funcionario = funcDoc.data();
        const aumento = funcionario.historicoAumentos[historicoIndex];

        if (!aumento) {
            mostrarMensagem("Registro de aumento não encontrado.", "error");
            return;
        }

        const dataFormatada = formatarData(aumento.data);
        const hojeFormatado = new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
        const tipoTexto = aumento.tipo === 'folha' ? 'Salário em Folha' : 'Bônus';

        const conteudo = `
            <html>
            <head>
                <title>Autorização de Aumento Salarial</title>
                <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0-alpha1/dist/css/bootstrap.min.css" rel="stylesheet">
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css">
                <style>
                    body { font-family: 'Segoe UI', system-ui, sans-serif; padding: 2rem; }
                    .termo-container { max-width: 800px; margin: auto; border: 1px solid #dee2e6; padding: 2.5rem; border-radius: 15px; }
                    .termo-header { text-align: center; border-bottom: 2px solid #0d6efd; padding-bottom: 1rem; margin-bottom: 2rem; }
                    .termo-header h2 { font-weight: 700; color: #0d6efd; }
                    .termo-body p { font-size: 1.1rem; line-height: 1.8; text-align: justify; }
                    .assinatura { margin-top: 80px; text-align: center; }
                </style>
            </head>
            <body>
                <div class="termo-container">
                    <div class="termo-header"><h2><i class="fas fa-award"></i> AUTORIZAÇÃO DE AUMENTO SALARIAL</h2></div>
                    <div class="termo-body">
                    <p>Eu, <strong>${aumento.assinatura}</strong>, na qualidade de diretor(a), autorizei a alteração salarial para o(a) colaborador(a) <strong>${funcionario.nome}</strong>, conforme os detalhes abaixo:</p>
                    <p><strong>Tipo de Aumento:</strong> ${tipoTexto}<br>
                       <strong>Valor do Aumento:</strong> R$ ${parseFloat(aumento.valor).toFixed(2)}<br>
                       <strong>Motivo:</strong> ${aumento.motivo}
                    </p>
                        <p style="text-align: right; margin-top: 40px;">${hojeFormatado}.</p>
                    </div>
                    <div class="assinatura"><p>_________________________________________</p><p><strong>${aumento.assinatura}</strong><br>Diretor(a)</p></div>
                    <div class="assinatura"><p>_________________________________________</p><p><strong>${funcionario.nome}</strong><br>Colaborador(a)</p></div>
                </div>
            </body>
            </html>`;

        openPrintWindow(conteudo, { autoPrint: true, name: '_blank' });

    } catch (error) {
        console.error("Erro ao visualizar termo de aumento:", error);
        mostrarMensagem("Falha ao gerar o termo para visualização.", "error");
    }
}

// --- INTEGRAÇÃO BIOMETRIA ANDROID (CORRIGIDA) ---

// --- INTEGRAÇÃO BIOMETRIA CONTROLID (NOVA LÓGICA) ---

let isLocalServerOnline = false;
const LOCAL_API_URL = 'http://localhost:3000';

/**
 * Verifica o status do servidor local e atualiza o badge na UI.
 */
async function detectarServidorLocal() {
    const badge = document.getElementById('local-server-status-badge');
    if (!badge) return;

    try {
        const response = await fetch(`${LOCAL_API_URL}/status`, { signal: AbortSignal.timeout(2000) });
        if (response.ok) {
            const data = await response.json();
            if (data.status === 'online') {
                badge.className = 'badge bg-success';
                badge.innerHTML = '<i class="fas fa-server me-1"></i> Servidor Local Ativo';
                isLocalServerOnline = true;
            } else {
                throw new Error(data.message);
            }
        } else {
            throw new Error(`Status: ${response.status}`);
        }
    } catch (error) {
        badge.className = 'badge bg-danger';
        badge.innerHTML = '<i class="fas fa-server me-1"></i> Servidor Local Offline';
        isLocalServerOnline = false;
    }
}

// Verifica o status do servidor a cada 10 segundos
setInterval(detectarServidorLocal, 10000);
// E também quando a página carrega
document.addEventListener('DOMContentLoaded', detectarServidorLocal);

/**
 * Função chamada ao clicar em um dedo no modal.
 * Decide entre o fluxo automático (servidor local) e o manual.
 */
async function selecionarDedo(dedo) {
    const funcionarioId = document.getElementById('form-funcionario').dataset.funcionarioId;
    if (!funcionarioId) {
        mostrarMensagem("ID do funcionário não encontrado.", "error");
        return;
    }

    if (isLocalServerOnline) {
        await cadastrarDigitalAutomatico(funcionarioId, dedo);
    } else {
        await cadastrarDigitalManual(funcionarioId, dedo);
    }
}

/**
 * Fluxo automático: Chama o servidor local para capturar a digital.
 */
async function cadastrarDigitalAutomatico(funcionarioId, dedo) {
    mostrarMensagem(`Aguardando digital no leitor para o dedo ${dedo.replace('_', ' ')}...`, 'info');

    try {
        const response = await fetch(`${LOCAL_API_URL}/capturar-digital`, { method: 'POST' });
        const data = await response.json();

        if (response.ok && data.success && data.template) {
            // Salva o template no Firestore
            await db.collection('funcionarios').doc(funcionarioId).update({
                [`biometrias.${dedo}`]: {
                    template: data.template, // Template em Base64
                    dataCadastro: firebase.firestore.FieldValue.serverTimestamp(),
                    ativa: true,
                    origem: 'ControlID_Automatico'
                },
                biometriaAtiva: true
            });
            mostrarMensagem(`✅ Digital do ${dedo.replace('_', ' ')} cadastrada com sucesso!`, 'success');
            carregarStatusBiometrias(funcionarioId); // Atualiza a UI
        } else {
            throw new Error(data.message || 'Falha na captura.');
        }
    } catch (error) {
        console.error("Erro no cadastro automático:", error);
        mostrarMensagem(`Falha ao capturar digital: ${error.message}`, 'error');
    }
}

/**
 * Fluxo de fallback: Abre a interface web do ControlID e pede confirmação manual.
 */
async function cadastrarDigitalManual(funcionarioId, dedo) {
    const confirmou = confirm(
        "O servidor local não está ativo.\n\n" +
        "1. A interface web do ControlID será aberta em uma nova aba.\n" +
        "2. Cadastre a digital do funcionário manualmente no dispositivo.\n" +
        "3. Volte para esta tela e clique em 'OK' para confirmar que o cadastro foi feito.\n\n" +
        "Deseja continuar?"
    );

    if (confirmou) {
        // Abre a interface do ControlID
        window.open('https://192.168.254.187', '_blank');

        // Salva um registro simples no Firestore indicando cadastro manual
        await db.collection('funcionarios').doc(funcionarioId).update({
            [`biometrias.${dedo}`]: {
                template: null, // Sem template real
                dataCadastro: firebase.firestore.FieldValue.serverTimestamp(),
                ativa: true,
                origem: 'ControlID_Manual'
            },
            biometriaAtiva: true
        });
        mostrarMensagem(`✅ Registro manual para o ${dedo.replace('_', ' ')} salvo!`, 'success');
        carregarStatusBiometrias(funcionarioId); // Atualiza a UI
    } else {
        mostrarMensagem("Cadastro cancelado.", "info");
    }
}

// As funções abrirModalSelecaoDedo, carregarStatusBiometrias e removerBiometria
// continuam as mesmas da sua versão corrigida, pois a lógica de UI é a mesma.
// Apenas a função `selecionarDedo` foi adaptada.

// ... (cole aqui as funções abrirModalSelecaoDedo, carregarStatusBiometrias e removerBiometria da sua versão corrigida)

// Variável global para saber qual dedo está sendo cadastrado
let dedoSelecionadoParaCadastro = null;

// 1. Função para abrir o modal
function abrirModalSelecaoDedo() {
    const form = document.getElementById('form-funcionario');
    const funcionarioId = form ? form.dataset.funcionarioId : null;

    if (!funcionarioId) {
        mostrarMensagem("Salve o funcionário antes de cadastrar a biometria.", "warning");
        return;
    }

    // Limpa estado anterior
    dedoSelecionadoParaCadastro = null;

    // Esconde status de leitura se visível
    const statusLeitura = document.getElementById('status-leitura-biometria');
    if (statusLeitura) statusLeitura.classList.add('d-none');

    // Carrega as biometrias existentes para mostrar os botões verdes
    carregarStatusBiometrias(funcionarioId);

    // Abre o modal
    const modal = new bootstrap.Modal(document.getElementById('modalSelecaoBiometria'));
    modal.show();
}

// 2. Função para carregar status das biometrias
async function carregarStatusBiometrias(funcionarioId) {
    try {
        const doc = await db.collection('funcionarios').doc(funcionarioId).get();
        const biometrias = doc.data()?.biometrias || {};

        // Para cada dedo que já existe, marca o botão como verde
        Object.keys(biometrias).forEach(dedo => {
            const btn = document.querySelector(`.btn-dedo[data-dedo="${dedo}"]`);
            if (btn) {
                btn.classList.remove('btn-outline-secondary');
                btn.classList.add('btn-success');
                btn.innerHTML = `<i class="fas fa-check-circle me-2"></i>${btn.innerText.replace(/<[^>]*>/g, '').trim()}`;
                // Muda a ação para remover
                btn.onclick = () => removerBiometria(funcionarioId, dedo);
            }
        });
    } catch (error) {
        console.error("Erro ao carregar biometrias:", error);
    }
}

// 3. Função chamada ao clicar em um dedo
function selecionarDedo(dedo) {
    const form = document.getElementById('form-funcionario');
    const funcionarioId = form ? form.dataset.funcionarioId : null;

    if (!funcionarioId) {
        mostrarMensagem("ID do funcionário não encontrado", "error");
        return;
    }

    // Guarda qual dedo foi selecionado
    dedoSelecionadoParaCadastro = dedo;

    // Mostra spinner
    const statusLeitura = document.getElementById('status-leitura-biometria');
    if (statusLeitura) {
        statusLeitura.classList.remove('d-none');
        statusLeitura.querySelector('span').textContent = `Coloque o dedo ${dedo.replace('_', ' ')} no sensor...`;
    }

    // Chama o Android
    if (window.AndroidBiometria && typeof window.AndroidBiometria.cadastrarBiometria === 'function') {
        window.AndroidBiometria.cadastrarBiometria(funcionarioId);
    } else {
        console.warn("Interface Android não encontrada. Simulando para teste...");
        // Simulação para teste no PC
        setTimeout(() => {
            window.onBiometriaCadastrada(funcionarioId, true);
        }, 2000);
    }
}

// 4. Callback do Android (CORRIGIDO - usa campo, não subcoleção)
window.onBiometriaCadastrada = async function (funcionarioId, sucesso) {
    // Esconde spinner
    const statusLeitura = document.getElementById('status-leitura-biometria');
    if (statusLeitura) statusLeitura.classList.add('d-none');

    if (sucesso && dedoSelecionadoParaCadastro) {
        try {
            const funcionarioRef = db.collection('funcionarios').doc(funcionarioId);

            // Prepara a atualização usando notação de ponto para não sobrescrever outras digitais
            const updateData = {};

            // Define a chave específica (ex: biometrias.medio_direito)
            updateData[`biometrias.${dedoSelecionadoParaCadastro}`] = {
                ativa: true,
                dataCadastro: firebase.firestore.FieldValue.serverTimestamp()
            };
            updateData['biometriaAtiva'] = true; // Flag geral

            // Executa a atualização atômica
            await funcionarioRef.update(updateData);

            mostrarMensagem(`✅ Digital ${dedoSelecionadoParaCadastro.replace('_', ' ')} cadastrada!`, 'success');

            // Atualiza visualmente o botão no modal
            const btn = document.querySelector(`.btn-dedo[data-dedo="${dedoSelecionadoParaCadastro}"]`);
            if (btn) {
                btn.classList.remove('btn-outline-secondary');
                btn.classList.add('btn-success');
                btn.innerHTML = `<i class="fas fa-check-circle me-2"></i>${btn.innerText.replace(/<[^>]*>/g, '').trim()}`;
                btn.onclick = () => removerBiometria(funcionarioId, dedoSelecionadoParaCadastro);
            }

        } catch (error) {
            console.error("Erro ao salvar biometria:", error);
            mostrarMensagem("Erro ao salvar no banco de dados", "error");
        }
    } else {
        mostrarMensagem("❌ Falha na leitura biométrica", "error");
    }

    // Limpa a seleção
    dedoSelecionadoParaCadastro = null;
};

// 5. Função para remover biometria
async function removerBiometria(funcionarioId, dedo) {
    if (!confirm(`Remover digital do ${dedo.replace('_', ' ')}?`)) return;

    try {
        const funcionarioRef = db.collection('funcionarios').doc(funcionarioId);

        // Usa FieldValue.delete() para remover apenas a chave específica do mapa
        const updateData = {};
        updateData[`biometrias.${dedo}`] = firebase.firestore.FieldValue.delete();

        await funcionarioRef.update(updateData);

        // Opcional: Verificar se ainda restam biometrias para atualizar a flag 'biometriaAtiva'
        // Mas para remoção rápida, isso já resolve o visual.

        mostrarMensagem(`✅ Digital removida`, 'success');

        // Reseta o botão
        const btn = document.querySelector(`.btn-dedo[data-dedo="${dedo}"]`);
        if (btn) {
            btn.classList.remove('btn-success');
            btn.classList.add('btn-outline-secondary');
            btn.innerHTML = btn.innerText.replace(/<[^>]*>/g, '').trim();
            btn.onclick = () => selecionarDedo(dedo);
        }

    } catch (error) {
        console.error("Erro ao remover biometria:", error);
        mostrarMensagem("Erro ao remover digital", "error");
    }
}

// --- Utilitário de Data para Exportação ---
function formatarDataExport(val) {
    if (!val) return '';
    let d = null;
    if (typeof val.toDate === 'function') d = val.toDate();
    else if (val.seconds !== undefined) d = new Date(val.seconds * 1000);
    else if (val instanceof Date) d = val;
    else if (typeof val === 'number') d = new Date(val);
    else if (typeof val === 'string' && val.trim() !== '') {
        const str = val.trim();
        if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
            return str.split(' ')[0];
        }
        if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
            const [ano, mes, dia] = str.split('T')[0].split('-').map(Number);
            return `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}`;
        }
        d = new Date(str);
    }
    if (d && !isNaN(d.getTime())) {
        const dia = String(d.getDate()).padStart(2, '0');
        const mes = String(d.getMonth() + 1).padStart(2, '0');
        const ano = d.getFullYear();
        return `${dia}/${mes}/${ano}`;
    }
    return '';
}

// Abrir modal para escolha do escopo da exportação (Todos vs Somente Ativos)
async function abrirModalExportarFuncionarios() {
    if (!funcionarios || funcionarios.length === 0) {
        mostrarMensagem("Carregando colaboradores...", "info");
        try {
            const snap = await db.collection('funcionarios').orderBy('nome').get();
            funcionarios = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (e) {
            console.error("Erro ao carregar colaboradores:", e);
            mostrarMensagem("Erro ao carregar colaboradores.", "error");
            return;
        }
    }

    const optAtivos = document.getElementById('export-opt-ativos');
    if (optAtivos) optAtivos.checked = true;

    atualizarContadorExportacao();

    const modalEl = document.getElementById('modalExportarFuncionarios');
    if (modalEl) {
        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();
    }
}

// Atualizar contador em tempo real dentro do modal de exportação
function atualizarContadorExportacao() {
    const isAtivos = document.getElementById('export-opt-ativos')?.checked ?? true;
    const cardAtivos = document.getElementById('card-export-ativos');
    const cardTodos = document.getElementById('card-export-todos');

    if (cardAtivos && cardTodos) {
        if (isAtivos) {
            cardAtivos.style.borderColor = '#198754';
            cardAtivos.style.backgroundColor = '#f0fdf4';
            cardTodos.style.borderColor = '#e2e8f0';
            cardTodos.style.backgroundColor = '#ffffff';
        } else {
            cardTodos.style.borderColor = '#0d6efd';
            cardTodos.style.backgroundColor = '#eff6ff';
            cardAtivos.style.borderColor = '#e2e8f0';
            cardAtivos.style.backgroundColor = '#ffffff';
        }
    }

    let lista = funcionarios || [];
    if (isAtivos) {
        lista = lista.filter(f => {
            const s = String(f.status || 'Ativo').trim().toUpperCase();
            return s !== 'INATIVO' && s !== 'DEMITIDO';
        });
    }

    const respeitarTela = document.getElementById('export-filtrar-tela')?.checked;
    if (respeitarTela) {
        const filtroEmpresaId = document.getElementById('filtro-empresa-funcionarios')?.value;
        const filtroSetor = document.getElementById('filtro-setor-funcionarios')?.value;
        const filtroNome = document.getElementById('filtro-nome-funcionarios')?.value?.toLowerCase().trim();
        const filtroSemSetor = document.getElementById('filtro-sem-setor-funcionarios')?.checked;

        if (filtroEmpresaId) lista = lista.filter(f => f.empresaId === filtroEmpresaId);
        if (filtroSetor) lista = lista.filter(f => f.setor === filtroSetor);
        if (filtroNome) lista = lista.filter(f => (f.nome && f.nome.toLowerCase().includes(filtroNome)) || (f.cpf && f.cpf.includes(filtroNome)));
        if (filtroSemSetor) lista = lista.filter(f => !f.setor || (typeof f.setor === 'string' && f.setor.trim() === ''));
    }

    const countEl = document.getElementById('export-total-count');
    if (countEl) {
        countEl.textContent = `${lista.length} colaborador(es)`;
    }
}

// Confirmar e iniciar exportação vinda do modal
async function confirmarExportacaoFuncionarios() {
    const escopo = document.querySelector('input[name="exportStatusOption"]:checked')?.value || 'ativos';
    const respeitarTela = document.getElementById('export-filtrar-tela')?.checked ?? true;

    const modalEl = document.getElementById('modalExportarFuncionarios');
    if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
    }

    await executarExportacaoCompleta(escopo, respeitarTela);
}

// Executar a exportação completa com todas as colunas
async function executarExportacaoCompleta(escopo = 'ativos', respeitarFiltrosTela = true) {
    if (typeof XLSX === 'undefined') {
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.17.0/xlsx.full.min.js";
        script.onload = () => executarExportacaoCompleta(escopo, respeitarFiltrosTela);
        document.head.appendChild(script);
        return;
    }

    if (!funcionarios || funcionarios.length === 0) {
        mostrarMensagem("Carregando colaboradores...", "info");
        try {
            const snap = await db.collection('funcionarios').orderBy('nome').get();
            funcionarios = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (e) {
            mostrarMensagem("Nenhum funcionário carregado para exportar.", "warning");
            return;
        }
    }

    try {
        mostrarMensagem("Gerando arquivo Excel...", "info");

        // 1. Filtrar pelo escopo selecionado (Somente Ativos vs Todos)
        let lista = [...funcionarios];
        if (escopo === 'ativos') {
            lista = lista.filter(f => {
                const s = String(f.status || 'Ativo').trim().toUpperCase();
                return s !== 'INATIVO' && s !== 'DEMITIDO';
            });
        }

        // 2. Respeitar filtros da tela caso solicitado
        if (respeitarFiltrosTela) {
            const filtroEmpresaId = document.getElementById('filtro-empresa-funcionarios')?.value;
            const filtroSetor = document.getElementById('filtro-setor-funcionarios')?.value;
            const filtroNome = document.getElementById('filtro-nome-funcionarios')?.value?.toLowerCase().trim();
            const filtroSemSetor = document.getElementById('filtro-sem-setor-funcionarios')?.checked;

            if (filtroEmpresaId) lista = lista.filter(f => f.empresaId === filtroEmpresaId);
            if (filtroSetor) lista = lista.filter(f => f.setor === filtroSetor);
            if (filtroNome) lista = lista.filter(f => (f.nome && f.nome.toLowerCase().includes(filtroNome)) || (f.cpf && f.cpf.includes(filtroNome)));
            if (filtroSemSetor) lista = lista.filter(f => !f.setor || (typeof f.setor === 'string' && f.setor.trim() === ''));
        }

        if (lista.length === 0) {
            mostrarMensagem("Nenhum funcionário corresponde aos critérios selecionados para exportação.", "warning");
            return;
        }

        // 3. Mapeamento auxiliar de empresas e líderes
        const empresasSnap = await db.collection('empresas').get();
        const empresasMap = {};
        empresasSnap.forEach(doc => {
            empresasMap[doc.id] = doc.data().nome;
        });

        const lideresMap = {};
        funcionarios.forEach(f => {
            if (f.id && f.nome) lideresMap[f.id] = f.nome;
        });

        // 4. Mapeamento completo de todas as colunas
        const dadosExportacao = lista.map(f => {
            const admissao = formatarDataExport(f.dataAdmissao);
            const demissao = formatarDataExport(f.dataRescisao || f.dataDesligamento || f.dataDemissao || null);
            const nascimento = formatarDataExport(f.dataNascimento);
            const statusFormatado = f.status || 'Ativo';

            return {
                "Nome": f.nome || '',
                "CPF": f.cpf || '',
                "RG": f.rg || '',
                "Matrícula": f.matricula || '',
                "Cód. RHiD": f.rhid || f.rhId || '',
                "Empresa": empresasMap[f.empresaId] || f.empresa || 'N/A',
                "Setor": f.setor || '',
                "Cargo": f.cargo || '',
                "Líder Imediato": lideresMap[f.liderId] || f.lider || '',
                "Salário (Folha)": parseFloat(f.salario) || 0,
                "Bônus / Por Fora": parseFloat(f.salarioPorFora) || 0,
                "Custo Total": parseFloat(f.custoTotal) || (parseFloat(f.salario) || 0),
                "Status": statusFormatado,
                "Condição Atual": f.condicao || 'Normal',
                "Tipo de Contrato": f.tipoContrato || '',
                "Regime de Trabalho": f.regimeTrabalho || '',
                "Jornada (h/sem)": f.jornada || '',
                "Data de Admissão": admissao,
                "Data de Rescisão / Desligamento": demissao,
                "Motivo do Desligamento": f.motivoDesligamento || f.tipoDemissao || '',
                "Data de Nascimento": nascimento,
                "Sexo": f.sexo || '',
                "Escolaridade": f.escolaridade || '',
                "E-mail": f.email || '',
                "Telefone": f.telefone || '',
                "CEP": f.endereco?.cep || '',
                "Logradouro": f.endereco?.logradouro || '',
                "Número": f.endereco?.numero || '',
                "Bairro": f.endereco?.bairro || '',
                "Cidade": f.endereco?.cidade || '',
                "UF": f.endereco?.estado || ''
            };
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(dadosExportacao);

        // Largura ideal de colunas
        ws['!cols'] = [
            { wch: 35 }, // Nome
            { wch: 15 }, // CPF
            { wch: 15 }, // RG
            { wch: 12 }, // Matrícula
            { wch: 12 }, // Cód RHiD
            { wch: 25 }, // Empresa
            { wch: 22 }, // Setor
            { wch: 22 }, // Cargo
            { wch: 25 }, // Líder
            { wch: 15 }, // Salário
            { wch: 16 }, // Bônus
            { wch: 15 }, // Custo Total
            { wch: 12 }, // Status
            { wch: 16 }, // Condição
            { wch: 16 }, // Tipo de Contrato
            { wch: 16 }, // Regime
            { wch: 12 }, // Jornada
            { wch: 16 }, // Admissão
            { wch: 22 }, // Data de Rescisão
            { wch: 26 }, // Motivo do Desligamento
            { wch: 16 }, // Nascimento
            { wch: 12 }, // Sexo
            { wch: 20 }, // Escolaridade
            { wch: 25 }, // Email
            { wch: 16 }, // Telefone
            { wch: 12 }, // CEP
            { wch: 30 }, // Logradouro
            { wch: 10 }, // Número
            { wch: 20 }, // Bairro
            { wch: 20 }, // Cidade
            { wch: 6 }   // UF
        ];

        const nomeArquivo = escopo === 'todos' 
            ? "Cadastro_Funcionarios_Todos_Completo.xlsx" 
            : "Cadastro_Funcionarios_Ativos_Completo.xlsx";

        XLSX.utils.book_append_sheet(wb, ws, "Funcionários");
        XLSX.writeFile(wb, nomeArquivo);

        mostrarMensagem(`Planilha (${escopo === 'todos' ? 'Todos os Colaboradores' : 'Somente Ativos'}) exportada com sucesso!`, "success");

    } catch (error) {
        console.error("Erro ao exportar excel completo:", error);
        mostrarMensagem("Erro ao exportar para Excel.", "error");
    }
}

// Wrapper padrão chamado pelo menu ou código existente
async function exportarFuncionariosExcel(escopo = null, respeitarFiltrosTela = null) {
    if (!escopo) {
        await abrirModalExportarFuncionarios();
        return;
    }
    await executarExportacaoCompleta(escopo, respeitarFiltrosTela ?? false);
}

async function exportarFuncionariosSimplesExcel() {
    if (typeof XLSX === 'undefined') {
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.17.0/xlsx.full.min.js";
        script.onload = () => exportarFuncionariosSimplesExcel();
        document.head.appendChild(script);
        return;
    }

    if (!funcionarios || funcionarios.length === 0) {
        mostrarMensagem("Nenhum funcionário carregado para exportar.", "warning");
        return;
    }

    try {
        const dadosExportacao = funcionarios.map(f => {
            const statusUpper = String(f.status || 'Ativo').trim().toUpperCase();
            const statusFormatado = (statusUpper === 'INATIVO' || statusUpper === 'DEMITIDO' || statusUpper === 'DESLIGADO') ? 'Inativo' : 'Ativo';
            return {
                "CPF": f.cpf || '',
                "Nome": f.nome || '',
                "Salário": f.salario || 0,
                "Status": statusFormatado
            };
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(dadosExportacao);
        XLSX.utils.book_append_sheet(wb, ws, "Funcionários");
        XLSX.writeFile(wb, "Cadastro_Simples_CPF_Nome_Salario.xlsx");

    } catch (error) {
        console.error("Erro ao exportar excel simples:", error);
        mostrarMensagem("Erro ao exportar para Excel.", "error");
    }
}

// Função para reprocessar custos de todos os funcionários
async function reprocessarCustosFuncionarios() {
    if (!confirm("Deseja reprocessar os custos de TODOS os funcionários? Isso pode levar alguns segundos.")) {
        return;
    }

    try {
        mostrarMensagem("Reprocessando custos... aguarde.", "info");

        const funcionariosSnap = await db.collection('funcionarios').get();
        const totalFuncionarios = funcionariosSnap.docs.length;
        let processados = 0;
        let erros = 0;

        // Criar barra de progresso
        const progressContainer = document.createElement('div');
        progressContainer.id = 'progress-container';
        progressContainer.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: white;
            padding: 20px;
            border-radius: 10px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            z-index: 9999;
            min-width: 300px;
        `;

        const progressBar = document.createElement('div');
        progressBar.style.cssText = `
            width: 100%;
            height: 20px;
            background-color: #f0f0f0;
            border-radius: 10px;
            overflow: hidden;
            margin-bottom: 10px;
        `;

        const progressFill = document.createElement('div');
        progressFill.style.cssText = `
            height: 100%;
            background-color: #007bff;
            width: 0%;
            transition: width 0.3s ease;
        `;

        const progressText = document.createElement('div');
        progressText.style.cssText = `
            text-align: center;
            font-weight: bold;
            color: #333;
        `;

        progressBar.appendChild(progressFill);
        progressContainer.appendChild(progressBar);
        progressContainer.appendChild(progressText);
        document.body.appendChild(progressContainer);

        // Função para atualizar progresso
        const atualizarProgresso = (processado, total) => {
            const percentual = Math.round((processado / total) * 100);
            progressFill.style.width = `${percentual}%`;
            progressText.textContent = `Processando... ${processado}/${total} (${percentual}%)`;
        };

        for (const [index, doc] of funcionariosSnap.docs.entries()) {
            const funcionario = doc.data();
            const salario = parseFloat(funcionario.salario || 0);
            const salarioPorFora = parseFloat(funcionario.salarioPorFora || 0);
            const empresaId = funcionario.empresaId;

            if (salario > 0 || salarioPorFora > 0) {
                try {
                    await atualizarCustoTotal(doc.id, salario, empresaId, salarioPorFora);
                    processados++;
                } catch (error) {
                    console.error(`Erro ao reprocessar custo do funcionário ${funcionario.nome}:`, error);
                    erros++;
                }
            }

            // Atualizar progresso a cada funcionário processado
            atualizarProgresso(index + 1, totalFuncionarios);
        }

        // Remover barra de progresso
        document.body.removeChild(progressContainer);

        if (erros === 0) {
            mostrarMensagem(`Custos reprocessados com sucesso para ${processados} funcionários!`, "success");
        } else {
            mostrarMensagem(`Custos reprocessados para ${processados} funcionários, com ${erros} erros.`, "warning");
        }

        await carregarFuncionarios();

    } catch (error) {
        console.error("Erro ao reprocessar custos:", error);
        mostrarMensagem("Erro ao reprocessar custos.", "error");

        // Remover barra de progresso em caso de erro
        const progressContainer = document.getElementById('progress-container');
        if (progressContainer) {
            document.body.removeChild(progressContainer);
        }
    }
}

// Exportar funções globais
window.abrirModalAumentoColetivo = abrirModalAumentoColetivo;
window.aplicarAumentoColetivo = aplicarAumentoColetivo;
window.desfazerUltimoAumentoMassa = desfazerUltimoAumentoMassa;
window.abrirModalExportarFuncionarios = abrirModalExportarFuncionarios;
window.confirmarExportacaoFuncionarios = confirmarExportacaoFuncionarios;
window.atualizarContadorExportacao = atualizarContadorExportacao;
window.executarExportacaoCompleta = executarExportacaoCompleta;
window.exportarFuncionariosExcel = exportarFuncionariosExcel;
window.exportarFuncionariosSimplesExcel = exportarFuncionariosSimplesExcel;
window.reprocessarCustosFuncionarios = reprocessarCustosFuncionarios;
window.abrirModalSelecaoDedo = abrirModalSelecaoDedo;
window.selecionarDedo = selecionarDedo;

async function atualizarSalariosPeloTeorema() {
    if (!confirm("Deseja sincronizar os salários (Folha) de todos os colaboradores ativos com os dados atuais do Teorema?")) return;
    
    try {
        mostrarMensagem("Buscando salários no Teorema... aguarde.", "info");
        const res = await fetch('http://localhost:3000/api/teorema-salarios');
        const json = await res.json();
        
        if (!json.success) throw new Error(json.error);
        
        const salariosTeorema = json.data; // { cpfLimpo: salario }
        
        mostrarMensagem("Sincronizando valores...", "info");
        const funcionariosSnap = await db.collection('funcionarios').where('status', 'in', ['Ativo', 'ATIVO']).get();
        let batch = db.batch();
        let cont = 0;
        let batchSize = 0;
        
        for (const doc of funcionariosSnap.docs) {
            const f = doc.data();
            const cpfLimpo = f.cpf ? String(f.cpf).replace(/\D/g, '') : null;
            
            if (cpfLimpo && salariosTeorema[cpfLimpo] !== undefined) {
                const novoSalario = salariosTeorema[cpfLimpo];
                const salarioAtual = parseFloat(f.salario || 0);
                
                if (novoSalario !== salarioAtual) {
                    batch.update(doc.ref, {
                        salario: novoSalario,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });
                    
                    cont++;
                    batchSize++;
                    
                    if (batchSize >= 400) {
                        await batch.commit();
                        batch = db.batch();
                        batchSize = 0;
                    }
                }
            }
        }
        
        if (batchSize > 0) {
            await batch.commit();
        }
        
        mostrarMensagem(`Sincronização concluída! ${cont} salários foram atualizados no sistema.`, "success");
        carregarFuncionarios(); // Recarrega a tabela
        
    } catch (error) {
        console.error(error);
        mostrarMensagem("Erro ao sincronizar salários: " + error.message, "error");
    }
}
window.atualizarSalariosPeloTeorema = atualizarSalariosPeloTeorema;

// Funções auxiliares para editar e excluir aumentos salariais
async function editarAumentoSalario(funcionarioId, historicoIndex) {
    try {
        const funcDoc = await db.collection('funcionarios').doc(funcionarioId).get();
        if (!funcDoc.exists) {
            mostrarMensagem("Funcionário não encontrado.", "error");
            return;
        }

        const funcionario = funcDoc.data();
        const aumento = funcionario.historicoAumentos[historicoIndex];

        if (!aumento) {
            mostrarMensagem("Registro de aumento não encontrado.", "error");
            return;
        }

        // Preencher o modal de aumento com os dados existentes
        document.getElementById('aumento-funcionario-id').value = funcionarioId;
        document.getElementById('aumento-funcionario-nome').value = funcionario.nome;
        document.getElementById('aumento-valor').value = aumento.valor;
        document.getElementById('aumento-data').value = formatarDataParaInput(aumento.data);
        document.getElementById('aumento-motivo').value = aumento.motivo;
        document.getElementById('aumento-assinatura').value = aumento.assinatura;

        // Selecionar o tipo de aumento correto
        const tipoAumentoRadio = document.querySelector(`input[name="tipo-aumento"][value="${aumento.tipo}"]`);
        if (tipoAumentoRadio) {
            tipoAumentoRadio.checked = true;
        }

        // Alterar o comportamento do botão salvar para edição
        const salvarBtn = document.querySelector('#aumentoSalarioModal .btn-primary');
        salvarBtn.textContent = 'Atualizar Aumento';
        salvarBtn.onclick = function () { atualizarAumentoExistente(funcionarioId, historicoIndex); };

        // Mostrar o modal
        const modalAumento = new bootstrap.Modal(document.getElementById('aumentoSalarioModal'));
        modalAumento.show();

    } catch (error) {
        console.error("Erro ao editar aumento salarial:", error);
        mostrarMensagem("Falha ao carregar dados do aumento.", "error");
    }
}

async function atualizarAumentoExistente(funcionarioId, historicoIndex) {
    try {
        const valorAumento = parseFloat(document.getElementById('aumento-valor').value);
        const dataAumento = document.getElementById('aumento-data').value;
        const motivoAumento = document.getElementById('aumento-motivo').value;
        const assinatura = document.getElementById('aumento-assinatura').value;
        const tipoAumento = document.querySelector('input[name="tipo-aumento"]:checked').value;

        if (!valorAumento || !dataAumento || !motivoAumento || !assinatura) {
            mostrarMensagem("Preencha todos os campos para atualizar o aumento.", "warning");
            return;
        }

        const funcRef = db.collection('funcionarios').doc(funcionarioId);
        const funcDoc = await funcRef.get();

        if (!funcDoc.exists) {
            mostrarMensagem("Funcionário não encontrado.", "error");
            return;
        }

        const funcionario = funcDoc.data();
        const aumentoAtual = funcionario.historicoAumentos[historicoIndex];

        if (!aumentoAtual) {
            mostrarMensagem("Registro de aumento não encontrado.", "error");
            return;
        }

        // Criar novo registro de aumento
        const novoRegistroAumento = {
            data: new Date(dataAumento.replace(/-/g, '\/')),
            valor: valorAumento,
            motivo: motivoAumento,
            assinatura: assinatura,
            tipo: tipoAumento,
            salarioAnterior: aumentoAtual.salarioAnterior,
            salarioPorForaAnterior: aumentoAtual.salarioPorForaAnterior,
            novoSalario: aumentoAtual.novoSalario // Mantém o mesmo para não afetar cálculos existentes
        };

        // Atualizar o array de histórico
        const historicoAtualizado = [...funcionario.historicoAumentos];
        historicoAtualizado[historicoIndex] = novoRegistroAumento;

        await funcRef.update({
            historicoAumentos: historicoAtualizado
        });

        bootstrap.Modal.getInstance(document.getElementById('aumentoSalarioModal')).hide();
        mostrarMensagem("Aumento salarial atualizado com sucesso!", "success");

        // Recarregar os detalhes do funcionário se estiverem abertos
        await carregarFuncionarios();

    } catch (error) {
        console.error("Erro ao atualizar aumento salarial:", error);
        mostrarMensagem("Falha ao atualizar o aumento.", "error");
    }
}

async function excluirAumentoSalario(funcionarioId, historicoIndex) {
    if (!confirm("Tem certeza que deseja excluir este registro de aumento salarial?")) {
        return;
    }

    try {
        const funcRef = db.collection('funcionarios').doc(funcionarioId);
        const funcDoc = await funcRef.get();

        if (!funcDoc.exists) {
            mostrarMensagem("Funcionário não encontrado.", "error");
            return;
        }

        const funcionario = funcDoc.data();

        if (!funcionario.historicoAumentos || historicoIndex >= funcionario.historicoAumentos.length) {
            mostrarMensagem("Registro de aumento não encontrado.", "error");
            return;
        }

        // Remover o item do array
        const historicoAtualizado = [...funcionario.historicoAumentos];
        historicoAtualizado.splice(historicoIndex, 1);

        await funcRef.update({
            historicoAumentos: historicoAtualizado
        });

        mostrarMensagem("Registro de aumento excluído com sucesso!", "success");

        // Recarregar os detalhes do funcionário se estiverem abertos
        await carregarFuncionarios();

    } catch (error) {
        console.error("Erro ao excluir aumento salarial:", error);
        mostrarMensagem("Falha ao excluir o registro de aumento.", "error");
    }
}

// Função auxiliar para abrir janela de impressão
function openPrintWindow(content, options = {}) {
    const { autoPrint = false, name = '_blank', specs = 'width=800,height=600' } = options;

    const printWindow = window.open('', name, specs);
    printWindow.document.open();
    printWindow.document.write(content);
    printWindow.document.close();

    if (autoPrint) {
        printWindow.focus();
        printWindow.print();
        // printWindow.close(); // Descomente se quiser fechar automaticamente após imprimir
    }
}

// --- AUMENTO SALARIAL EM MASSA ---

function abrirModalAumentoColetivo() {
    const modalEl = document.getElementById('modalAumentoColetivo');
    if (modalEl) {
        // Resetar formulário
        const form = document.getElementById('form-aumento-coletivo');
        if (form) form.reset();

        // Definir data de corte como hoje por padrão
        const dataCorteInput = document.getElementById('aumento-coletivo-data-corte');
        if (dataCorteInput) dataCorteInput.valueAsDate = new Date();

        const modal = new bootstrap.Modal(modalEl);
        modal.show();
    } else {
        mostrarMensagem("Modal de aumento coletivo não encontrado.", "error");
    }
}

async function aplicarAumentoColetivo() {
    const percentualInput = document.getElementById('aumento-coletivo-percentual');
    const dataCorteInput = document.getElementById('aumento-coletivo-data-corte');
    const motivoInput = document.getElementById('aumento-coletivo-motivo');

    const percentual = parseFloat(percentualInput.value);
    const dataCorte = new Date(dataCorteInput.value + 'T23:59:59');
    const motivo = motivoInput.value.trim();

    if (isNaN(percentual) || percentual === 0) {
        mostrarMensagem("Porcentagem inválida.", "warning");
        return;
    }
    if (!dataCorteInput.value) {
        mostrarMensagem("Data de corte é obrigatória.", "warning");
        return;
    }

    if (!confirm(`Confirma o aumento de ${percentual}% para funcionários admitidos até ${dataCorte.toLocaleDateString()}?`)) {
        return;
    }

    try {
        mostrarMensagem("Aplicando aumentos... aguarde.", "info");

        const funcionariosSnap = await db.collection('funcionarios').where('status', '==', 'Ativo').get();
        const batch = db.batch();
        let count = 0;
        const dataAumento = new Date();

        funcionariosSnap.forEach(doc => {
            const func = doc.data();
            const dataAdmissao = func.dataAdmissao?.toDate ? func.dataAdmissao.toDate() : new Date(func.dataAdmissao);

            if (dataAdmissao <= dataCorte) {
                const salarioAtual = parseFloat(func.salario || 0);
                if (salarioAtual > 0) {
                    const novoSalario = salarioAtual * (1 + (percentual / 100));

                    const funcRef = db.collection('funcionarios').doc(doc.id);
                    batch.update(funcRef, {
                        salario: parseFloat(novoSalario.toFixed(2)),
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });

                    const registroAumento = {
                        data: dataAumento,
                        valor: parseFloat((novoSalario - salarioAtual).toFixed(2)),
                        motivo: `${motivo} (${percentual}%)`,
                        assinatura: 'Sistema (Coletivo)',
                        tipo: 'folha',
                        salarioAnterior: salarioAtual,
                        novoSalario: parseFloat(novoSalario.toFixed(2))
                    };
                    batch.update(funcRef, {
                        historicoAumentos: firebase.firestore.FieldValue.arrayUnion(registroAumento)
                    });
                    count++;
                }
            }
        });

        if (count > 0) {
            await batch.commit();
            mostrarMensagem(`Aumento aplicado com sucesso para ${count} funcionários!`, "success");
            bootstrap.Modal.getInstance(document.getElementById('modalAumentoColetivo')).hide();
            carregarFuncionarios();
        } else {
            mostrarMensagem("Nenhum funcionário encontrado com os critérios selecionados.", "warning");
        }

    } catch (error) {
        console.error("Erro no aumento coletivo:", error);
        mostrarMensagem("Erro ao aplicar aumento coletivo.", "error");
    }
}

async function abrirModalAumentoMassa() {
    const percentual = prompt("Digite a porcentagem de aumento para TODOS os funcionários (apenas salário em folha):", "6.0");
    if (percentual === null) return;

    const pct = parseFloat(percentual.replace(',', '.'));
    if (isNaN(pct) || pct <= 0) {
        mostrarMensagem("Porcentagem inválida.", "warning");
        return;
    }

    if (confirm(`ATENÇÃO: Isso aplicará um aumento de ${pct}% no salário em folha de TODOS os funcionários ativos.\n\nConfirma esta operação?`)) {
        aplicarAumentoMassa(pct);
    }
}

async function aplicarAumentoMassa(percentual) {
    try {
        mostrarMensagem("Aplicando aumentos... aguarde.", "info");

        const funcionariosSnap = await db.collection('funcionarios').where('status', '==', 'Ativo').get();
        const batch = db.batch();
        const historicoBackup = [];
        const dataAumento = new Date();

        funcionariosSnap.forEach(doc => {
            const func = doc.data();
            const salarioAtual = parseFloat(func.salario || 0);

            if (salarioAtual > 0) {
                const novoSalario = salarioAtual * (1 + (percentual / 100));

                // Salva dados para backup/undo
                historicoBackup.push({
                    id: doc.id,
                    salarioAnterior: salarioAtual
                });

                // Atualiza funcionário
                const funcRef = db.collection('funcionarios').doc(doc.id);
                batch.update(funcRef, {
                    salario: parseFloat(novoSalario.toFixed(2)),
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                });

                // Adiciona ao histórico individual (opcional, mas recomendado)
                const registroAumento = {
                    data: dataAumento,
                    valor: parseFloat((novoSalario - salarioAtual).toFixed(2)),
                    motivo: `Dissídio/Aumento em Massa (${percentual}%)`,
                    assinatura: 'Sistema',
                    tipo: 'folha',
                    salarioAnterior: salarioAtual,
                    novoSalario: parseFloat(novoSalario.toFixed(2))
                };
                batch.update(funcRef, {
                    historicoAumentos: firebase.firestore.FieldValue.arrayUnion(registroAumento)
                });
            }
        });

        // Salva o log do lote para permitir desfazer
        const logRef = db.collection('historico_aumentos_massa').doc();
        batch.set(logRef, {
            data: firebase.firestore.FieldValue.serverTimestamp(),
            percentual: percentual,
            funcionariosAfetados: historicoBackup,
            criadoPor: firebase.auth().currentUser?.uid
        });

        await batch.commit();
        mostrarMensagem(`Aumento de ${percentual}% aplicado com sucesso para ${historicoBackup.length} funcionários!`, "success");
        carregarFuncionarios();

    } catch (error) {
        console.error("Erro no aumento em massa:", error);
        mostrarMensagem("Erro ao aplicar aumento em massa.", "error");
    }
}

async function desfazerUltimoAumentoMassa() {
    if (!confirm("Deseja desfazer o ÚLTIMO aumento em massa aplicado? Isso reverterá os salários para o valor anterior.")) return;

    try {
        let logDoc = null;

        // Tenta buscar ordenado
        try {
            const logsSnap = await db.collection('historico_aumentos_massa').orderBy('data', 'desc').limit(1).get();
            if (!logsSnap.empty) {
                logDoc = logsSnap.docs[0];
            }
        } catch (queryError) {
            console.warn("Erro na query ordenada, tentando busca simples...", queryError);
            // Fallback: busca tudo e ordena em memória
            const allLogsSnap = await db.collection('historico_aumentos_massa').get();
            if (!allLogsSnap.empty) {
                const docs = allLogsSnap.docs.sort((a, b) => {
                    const aDate = a.data().data?.toDate?.() || new Date(a.data().data);
                    const bDate = b.data().data?.toDate?.() || new Date(b.data().data);
                    return bDate.getTime() - aDate.getTime();
                });
                logDoc = docs[0];
            }
        }

        if (!logDoc) {
            mostrarMensagem("Nenhum histórico de aumento em massa encontrado.", "warning");
            return;
        }

        const logData = logDoc.data();
        if (!logData.funcionariosAfetados || logData.funcionariosAfetados.length === 0) {
            mostrarMensagem("Histórico de aumento em massa vazio ou inválido.", "warning");
            return;
        }

        const batch = db.batch();
        const dataAtualizacao = firebase.firestore.FieldValue.serverTimestamp();

        logData.funcionariosAfetados.forEach(item => {
            const funcRef = db.collection('funcionarios').doc(item.id);
            batch.update(funcRef, {
                salario: parseFloat(item.salarioAnterior || 0),
                updatedAt: dataAtualizacao
            });
        });

        // Deleta o log após reverter
        batch.delete(logDoc.ref);

        await batch.commit();
        mostrarMensagem(`Aumento em massa revertido para ${logData.funcionariosAfetados.length} funcionários.`, "success");
        await carregarFuncionarios();

    } catch (error) {
        console.error("Erro ao desfazer aumento em massa:", error);
        mostrarMensagem("Erro ao desfazer aumento em massa: " + error.message, "error");
    }
}

/**
 * Processa um arquivo Excel (.xlsx) para atualizar dados de funcionários existentes.
 * A função lê a primeira planilha do arquivo, converte para JSON e atualiza
 * os registros no Firestore com base na correspondência de CPF.
 */
async function processarArquivoAtualizacaoXLSX() {
    const fileInput = document.getElementById('csv-atualizacao-file-input');
    const file = fileInput.files[0];
    const btn = document.getElementById('btn-iniciar-atualizacao');
    const resultadoDiv = document.getElementById('atualizacao-resultado');
    const resumoDiv = document.getElementById('atualizacao-resumo');
    const errosLista = document.getElementById('atualizacao-erros-lista');

    if (!file) {
        mostrarMensagem("Por favor, selecione um arquivo Excel (.xlsx).", "warning");
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processando...';
    resultadoDiv.style.display = 'block';
    resumoDiv.innerHTML = 'Analisando arquivo...';
    errosLista.innerHTML = '';

    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const data = new Uint8Array(e.target.result);
            // Usar {cellDates: true} para que o XLSX tente converter datas automaticamente
            const workbook = XLSX.read(data, { type: 'array', cellDates: true });
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];
            // Usar {raw: false} para obter valores formatados (bom para CPF como texto)
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { raw: false });

            if (jsonData.length === 0) {
                resumoDiv.innerHTML = '<span class="text-danger">O arquivo está vazio ou a primeira planilha não contém dados.</span>';
                btn.disabled = false;
                btn.innerHTML = 'Iniciar Atualização';
                return;
            }

            if (!jsonData[0].hasOwnProperty('cpf')) {
                resumoDiv.innerHTML = '<span class="text-danger">Arquivo inválido! A coluna "cpf" é obrigatória para a atualização.</span>';
                btn.disabled = false;
                btn.innerHTML = 'Iniciar Atualização';
                return;
            }

            // Cache de empresas para evitar múltiplas buscas no banco
            const empresasSnap = await db.collection('empresas').get();
            const empresasMap = new Map(empresasSnap.docs.map(doc => [doc.data().nome.toLowerCase(), doc.id]));

            let updatedCount = 0;
            let createdCount = 0;
            let notFoundCount = 0;
            let errorCount = 0;
            const notFoundCpfs = [];
            let batch = db.batch();
            let batchSize = 0;

            for (const [i, row] of jsonData.entries()) {
                // Busca CPF de forma case-insensitive
                let cpfRaw = null;
                for (const key in row) {
                    if (key.toLowerCase().includes('cpf')) {
                        cpfRaw = row[key]?.toString().trim();
                        break;
                    }
                }
                const cpf = cpfRaw ? cpfRaw.replace(/\D/g, '') : '';

                if (!cpf) {
                    errorCount++;
                    const li = document.createElement('li');
                    li.className = 'list-group-item list-group-item-danger';
                    li.textContent = `Linha ${i + 2}: CPF não encontrado ou inválido.`;
                    errosLista.appendChild(li);
                    continue;
                }

                try {
                    const querySnapshot = await db.collection('funcionarios').where('cpf', '==', cpf).limit(1).get();

                    if (!querySnapshot.empty) {
                        const doc = querySnapshot.docs[0];
                        const updateData = {};

                        // Mapeia colunas do Excel para campos do Firestore de forma flexível
                        for (const key in row) {
                            if (!row.hasOwnProperty(key) || row[key] === null || row[key] === undefined) {
                                continue;
                            }

                            const lowerKey = key.toLowerCase();
                            let field = null;

                            // Mapeamento flexível baseado em palavras-chave
                            if (lowerKey.includes('nome') && !lowerKey.includes('empresa')) {
                                field = 'nome';
                            } else if (lowerKey.includes('cpf')) {
                                continue; // CPF já usado para identificação
                            } else if (lowerKey.includes('matr')) {
                                field = 'matricula';
                            } else if (lowerKey.includes('empresa')) {
                                field = 'empresaNome';
                            } else if (lowerKey.includes('setor')) {
                                field = 'setor';
                            } else if (lowerKey.includes('cargo') || lowerKey.includes('função') || lowerKey.includes('funcao')) {
                                field = 'cargo';
                            } else if (lowerKey.includes('sal') && (lowerKey.includes('fora') || lowerKey.includes('extra'))) {
                                field = 'salarioPorFora';
                            } else if (lowerKey.includes('sal')) {
                                field = 'salario';
                            } else if (lowerKey.includes('admiss')) {
                                field = 'dataAdmissao';
                            } else if (lowerKey.includes('nasc')) {
                                field = 'dataNascimento';
                            } else if (lowerKey.includes('email')) {
                                field = 'email';
                            } else if (lowerKey.includes('telefone') || lowerKey.includes('fone') || lowerKey.includes('celular')) {
                                field = 'telefone';
                            } else if (lowerKey === 'sexo' || lowerKey.includes('gênero') || lowerKey.includes('genero')) {
                                field = 'sexo';
                            } else if (lowerKey.includes('pis')) {
                                field = 'pis';
                            } else if (lowerKey.includes('status')) {
                                field = 'status';
                            }

                            if (!field) continue; // Ignora colunas não mapeadas

                            const value = row[key];

                            // Permite atualizar para string vazia apenas para campos de texto
                            if (value === '' && ['nome', 'matricula', 'setor', 'cargo', 'email', 'telefone', 'sexo', 'endereco.cep', 'endereco.logradouro', 'endereco.numero', 'endereco.bairro', 'endereco.cidade', 'endereco.estado'].includes(field)) {
                                updateData[field] = '';
                            } else if (value !== '') {
                                if (field === 'empresaNome') {
                                    const empresaId = empresasMap.get(value.toString().toLowerCase());
                                    if (empresaId) updateData['empresaId'] = empresaId;
                                } else if (field === 'dataNascimento' || field === 'dataAdmissao') {
                                    // Tenta parsear data do formato brasileiro dd/mm/yyyy ou ISO yyyy-mm-dd
                                    let parsedDate = null;
                                    if (value instanceof Date && !isNaN(value)) {
                                        parsedDate = value;
                                    } else if (typeof value === 'string') {
                                        const dateStr = value.trim();
                                        // Tenta formato BR
                                        let match = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
                                        if (match) {
                                            const [, day, month, year] = match;
                                            parsedDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                                        } else {
                                            // Tenta formato ISO (yyyy-mm-dd)
                                            match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
                                            if (match) {
                                                const [, year, month, day] = match;
                                                parsedDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                                            }
                                        }
                                    }
                                    if (parsedDate && !isNaN(parsedDate.getTime())) {
                                        updateData[field] = firebase.firestore.Timestamp.fromDate(parsedDate);
                                    }
                                } else if (field === 'salario' || field === 'salarioPorFora') {
                                    const salario = parseFloat(value.toString().replace(',', '.'));
                                    if (!isNaN(salario)) updateData[field] = salario;
                                } else if (field === 'status') {
                                    updateData[field] = value;
                                } else {
                                    updateData[field] = value;
                                }
                            }
                        }

                        if (Object.keys(updateData).length > 0) {
                            updateData.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
                            batch.update(doc.ref, updateData);
                            updatedCount++;
                            batchSize++;
                        }

                        if (batchSize >= 400) {
                            await batch.commit();
                            batch = db.batch();
                            batchSize = 0;
                        }

                    } else {
                        // Lógica de Criação (Novo Funcionário)
                        const newData = {
                            cpf: cpf,
                            status: 'Ativo',
                            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                            createdByUid: firebase.auth().currentUser?.uid,
                            endereco: {}
                        };

                        let hasData = false;

                        for (const key in row) {
                            if (!row.hasOwnProperty(key) || row[key] === null || row[key] === undefined) {
                                continue;
                            }

                            const lowerKey = key.toLowerCase();
                            let field = null;

                            // Mapeamento flexível (mesma lógica da atualização)
                            if (lowerKey.includes('nome') && !lowerKey.includes('empresa')) {
                                field = 'nome';
                            } else if (lowerKey.includes('cpf')) {
                                continue;
                            } else if (lowerKey.includes('matr')) {
                                field = 'matricula';
                            } else if (lowerKey.includes('empresa')) {
                                field = 'empresaNome';
                            } else if (lowerKey.includes('setor')) {
                                field = 'setor';
                            } else if (lowerKey.includes('cargo') || lowerKey.includes('função') || lowerKey.includes('funcao')) {
                                field = 'cargo';
                            } else if (lowerKey.includes('sal')) {
                                field = 'salario';
                            } else if (lowerKey.includes('admiss')) {
                                field = 'dataAdmissao';
                            } else if (lowerKey.includes('nasc')) {
                                field = 'dataNascimento';
                            } else if (lowerKey.includes('email')) {
                                field = 'email';
                            } else if (lowerKey.includes('telefone') || lowerKey.includes('fone') || lowerKey.includes('celular')) {
                                field = 'telefone';
                            } else if (lowerKey.includes('status')) {
                                field = 'status';
                            }

                            if (!field) continue;

                            const value = row[key];
                            let finalValue = value;

                            // Processamento de valores
                            if (field === 'empresaNome') {
                                const empresaId = empresasMap.get(value.toString().toLowerCase());
                                if (empresaId) {
                                    newData['empresaId'] = empresaId;
                                    continue;
                                }
                            } else if (field === 'dataNascimento' || field === 'dataAdmissao') {
                                let parsedDate = null;
                                if (value instanceof Date && !isNaN(value)) {
                                    parsedDate = value;
                                } else if (typeof value === 'string') {
                                    const dateStr = value.trim();
                                    const dateRegex = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
                                    const match = dateStr.match(dateRegex);
                                    if (match) {
                                        const [, day, month, year] = match;
                                        parsedDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                                        if (isNaN(parsedDate.getTime())) parsedDate = null;
                                    }
                                }
                                if (parsedDate) {
                                    finalValue = firebase.firestore.Timestamp.fromDate(parsedDate);
                                } else {
                                    continue;
                                }
                            } else if (field === 'salario') {
                                const salario = parseFloat(value.toString().replace(',', '.'));
                                if (!isNaN(salario)) finalValue = salario;
                                else continue;
                            } else {
                                finalValue = value;
                            }

                            // Atribuição
                            newData[field] = finalValue;
                            hasData = true;
                        }

                        if (hasData && newData.nome) {
                            const newDocRef = db.collection('funcionarios').doc();
                            batch.set(newDocRef, newData);
                            createdCount++;
                            batchSize++;

                            if (batchSize >= 400) {
                                await batch.commit();
                                batch = db.batch();
                                batchSize = 0;
                            }
                        } else {
                            if (!newData.nome) {
                                errorCount++;
                                // Opcional: Logar erro de falta de nome
                            }
                        }
                    }
                } catch (err) {
                    errorCount++;
                    const li = document.createElement('li');
                    li.className = 'list-group-item list-group-item-danger';
                    li.textContent = `Linha ${i + 2} (CPF: ${cpf}): Erro - ${err.message}`;
                    errosLista.appendChild(li);
                }
            }

            if (batchSize > 0) await batch.commit();

            resumoDiv.innerHTML = `<p class="mb-1"><strong class="text-success">${updatedCount}</strong> atualizados. <strong class="text-primary">${createdCount}</strong> criados.</p><p class="mb-1"><strong class="text-danger">${errorCount}</strong> erros.</p>`;
            if (notFoundCpfs.length > 0) errosLista.innerHTML += `<li class="list-group-item list-group-item-warning">CPFs não encontrados: ${notFoundCpfs.join(', ')}</li>`;
            if (typeof carregarFuncionarios === 'function') carregarFuncionarios();

        } catch (readError) {
            resumoDiv.innerHTML = `<span class="text-danger">Erro ao ler o arquivo Excel: ${readError.message}</span>`;
        } finally {
            btn.disabled = false;
            btn.innerHTML = 'Iniciar Atualização';
        }
    };
    reader.readAsArrayBuffer(file);
}


// ============================================
// INTEGRAÇÃO COM CONTROLID (LEITOR DE DIGITAIS)
// ============================================

class LeitorControlID {
    constructor(ip = '192.168.254.187') {
        this.ip = ip;
        this.ws = null;
        this.callbacks = new Map();
        this.id = 1;
        this.conectado = false;
    }

    async conectar() {
        return new Promise((resolve, reject) => {
            try {
                // Tenta primeiro com WebSocket seguro
                this.ws = new WebSocket(`wss://${this.ip}:8181/plugin`);

                this.ws.onopen = () => {

                    this.conectado = true;
                    resolve();
                };

                this.ws.onerror = (error) => {

                    // Se falhar, tenta sem SSL
                    this.ws = new WebSocket(`ws://${this.ip}:8181/plugin`);

                    this.ws.onopen = () => {

                        this.conectado = true;
                        resolve();
                    };

                    this.ws.onerror = (err) => {
                        this.conectado = false;
                        reject(new Error('Não foi possível conectar ao leitor'));
                    };
                };

                this.ws.onmessage = (event) => {
                    this.processarMensagem(event.data);
                };

            } catch (error) {
                reject(error);
            }
        });
    }

    processarMensagem(data) {
        try {
            const msg = JSON.parse(data);


            if (msg.id && this.callbacks.has(msg.id)) {
                const callback = this.callbacks.get(msg.id);
                callback(msg);
                this.callbacks.delete(msg.id);
            }
        } catch (e) {

        }
    }

    capturarDigital(callback) {
        if (!this.conectado) {
            mostrarMensagem('Leitor não conectado. Tente novamente.', 'warning');
            return;
        }

        const id = this.id++;
        this.callbacks.set(id, callback);

        this.ws.send(JSON.stringify({
            id: id,
            method: 'CaptureFingerprint',
            params: {}
        }));

        return id;
    }

    desconectar() {
        if (this.ws) {
            this.ws.close();
            this.conectado = false;
        }
    }
}

// Criar instância global do leitor
const leitorControlID = new LeitorControlID('192.168.254.187');

// ============================================
// FUNÇÃO PARA CADASTRAR DIGITAL VIA CONTROLID
// ============================================

async function cadastrarDigitalManual(funcionarioId, dedo) {
    // Abre a interface do ControlID
    window.open('http://192.168.254.187', '_blank');

    // Mostra instruções
    mostrarMensagem(`
        📋 INSTRUÇÕES:
        1. Na interface do ControlID, vá em USUÁRIOS
        2. Crie um usuário temporário com o nome do funcionário
        3. Cadastre a digital
        4. Volte aqui e clique em CONFIRMAR
    `, 'info', 15000);

    // Botão para confirmar
    return new Promise((resolve) => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-success btn-lg fixed-bottom m-3';
        btn.innerHTML = '✅ JÁ CADASTREI A DIGITAL';
        btn.onclick = async () => {
            btn.remove();

            // Marca como cadastrado no Firestore
            await db.collection('funcionarios').doc(funcionarioId).update({
                [`biometrias.${dedo}`]: {
                    cadastradoVia: 'controlid_manual',
                    dataCadastro: firebase.firestore.FieldValue.serverTimestamp(),
                    ativa: true
                },
                biometriaAtiva: true
            });

            mostrarMensagem('✅ Digital cadastrada!', 'success');
            resolve();
        };
        document.body.appendChild(btn);
    });
}

// ============================================
// FUNÇÃO PARA IDENTIFICAR FUNCIONÁRIO PELA DIGITAL
// ============================================

async function identificarFuncionarioPorDigital() {
    try {
        mostrarMensagem('👆 Coloque o dedo no leitor do relógio...', 'info');

        if (!leitorControlID.conectado) {
            await leitorControlID.conectar();
        }

        return new Promise((resolve, reject) => {
            leitorControlID.capturarDigital(async (resposta) => {
                if (resposta.result && resposta.result.template) {
                    try {
                        // Busca no Firestore por esse template
                        const snapshot = await db.collection('funcionarios')
                            .where('biometrias', '!=', null)
                            .get();

                        let funcionarioEncontrado = null;

                        snapshot.forEach(doc => {
                            const dados = doc.data();
                            // Verifica em todas as biometrias do funcionário
                            if (dados.biometrias) {
                                for (const [dedo, bio] of Object.entries(dados.biometrias)) {
                                    if (bio.template === resposta.result.template && bio.ativa) {
                                        funcionarioEncontrado = {
                                            id: doc.id,
                                            ...dados,
                                            dedoUsado: dedo
                                        };
                                        break;
                                    }
                                }
                            }
                        });

                        if (funcionarioEncontrado) {
                            mostrarMensagem(`✅ Identificado: ${funcionarioEncontrado.nome}`, 'success');
                            resolve(funcionarioEncontrado);
                        } else {
                            mostrarMensagem('❌ Digital não encontrada no sistema', 'error');
                            reject(new Error('Digital não cadastrada'));
                        }

                    } catch (error) {
                        console.error('Erro na busca:', error);
                        mostrarMensagem('❌ Erro ao buscar digital no sistema', 'error');
                        reject(error);
                    }
                } else {
                    mostrarMensagem('❌ Falha na leitura. Tente novamente.', 'error');
                    reject(new Error('Falha na leitura'));
                }
            });
        });

    } catch (error) {
        console.error('Erro no leitor:', error);
        mostrarMensagem('❌ Erro ao conectar com leitor', 'error');
        throw error;
    }
}

// ============================================
// SUBSTITUIR A FUNÇÃO DE CADASTRO DE BIOMETRIA
// ============================================

// Modificar a função selecionarDedo para usar o ControlID em vez do Android
const selecionarDedoOriginal = selecionarDedo;
window.selecionarDedo = async function (dedo) {
    const form = document.getElementById('form-funcionario');
    const funcionarioId = form ? form.dataset.funcionarioId : null;

    if (!funcionarioId) {
        mostrarMensagem("ID do funcionário não encontrado", "error");
        return;
    }

    // Guarda qual dedo foi selecionado
    dedoSelecionadoParaCadastro = dedo;

    // Mostra spinner
    const statusLeitura = document.getElementById('status-leitura-biometria');
    if (statusLeitura) {
        statusLeitura.classList.remove('d-none');
        statusLeitura.querySelector('span').textContent = `Coloque o dedo ${dedo.replace('_', ' ')} no leitor do relógio...`;
    }

    try {
        // Usa o ControlID em vez do Android
        await cadastrarDigitalManual(funcionarioId, dedo);

        // Fecha o modal de seleção de dedo
        const modal = bootstrap.Modal.getInstance(document.getElementById('modalSelecaoBiometria'));
        if (modal) modal.hide();

    } catch (error) {
        console.error('Erro no cadastro:', error);
    } finally {
        // Esconde spinner
        if (statusLeitura) {
            statusLeitura.classList.add('d-none');
        }
    }
};

// ============================================
// FUNÇÃO PARA TESTAR CONEXÃO COM O LEITOR
// ============================================

async function testarLeitorControlID() {
    try {
        mostrarMensagem('🔌 Conectando ao leitor...', 'info');
        await leitorControlID.conectar();
        mostrarMensagem('✅ Leitor conectado com sucesso!', 'success');
        leitorControlID.desconectar();
    } catch (error) {
        mostrarMensagem('❌ Erro ao conectar ao leitor', 'error');
    }
}

// Adicionar botão de teste no modal de biometria (opcional)
function adicionarBotaoTesteLeitor() {
    const modalFooter = document.querySelector('#modalSelecaoBiometria .modal-footer');
    if (modalFooter && !document.getElementById('btn-testar-leitor')) {
        const btnTeste = document.createElement('button');
        btnTeste.id = 'btn-testar-leitor';
        btnTeste.className = 'btn btn-outline-info btn-sm';
        btnTeste.innerHTML = '<i class="fas fa-plug"></i> Testar Leitor';
        btnTeste.onclick = testarLeitorControlID;
        modalFooter.appendChild(btnTeste);
    }
}

// Removido listener automático - inicializado via showSection / initializarFuncionarios
setTimeout(adicionarBotaoTesteLeitor, 2000);

// ============================================
// BATCH TRANSFER FUNCTIONALITIES
// ============================================

// ============================================
// BATCH TRANSFER FUNCTIONALITIES
// ============================================

function atualizarContadorSelecaoModal() {
    const checkedBoxes = document.querySelectorAll('.check-lote-modal:checked');
    const countSpan = document.getElementById('lote-count-selecionados');
    if (countSpan) {
        countSpan.innerText = checkedBoxes.length;
    }
}

async function abrirModalTransferenciaLote() {
    try {
        // Preenche as empresas de Origem e Destino
        const selectEmpresaOrigem = document.getElementById('lote-empresa-origem');
        const selectEmpresaDestino = document.getElementById('lote-empresa-destino');
        const selectSetorOrigem = document.getElementById('lote-setor-origem');
        const selectSetorDestino = document.getElementById('lote-setor-destino');
        const containerFuncionarios = document.getElementById('lote-lista-funcionarios');
        const countSpan = document.getElementById('lote-count-selecionados');

        if (countSpan) countSpan.innerText = '0';
        if (containerFuncionarios) {
            containerFuncionarios.innerHTML = '<span class="text-muted small">Selecione a empresa de origem para carregar os colaboradores...</span>';
        }

        const empresasSnapshot = await db.collection('empresas')
            .orderBy('nome')
            .get();

        const empresasOptions = ['<option value="">Selecione a empresa...</option>'];
        empresasSnapshot.forEach(doc => {
            empresasOptions.push(`<option value="${doc.id}">${doc.data().nome}</option>`);
        });

        if (selectEmpresaOrigem) {
            selectEmpresaOrigem.innerHTML = empresasOptions.join('');
            if (selectSetorOrigem) selectSetorOrigem.innerHTML = '<option value="">Selecione a empresa primeiro</option>';
        }

        if (selectEmpresaDestino) {
            selectEmpresaDestino.innerHTML = empresasOptions.join('');
            if (selectSetorDestino) selectSetorDestino.innerHTML = '<option value="">Selecione a empresa primeiro</option>';
        }

        // Evento change da Empresa de Origem
        if (selectEmpresaOrigem && !selectEmpresaOrigem.__boundLoteOrigem) {
            selectEmpresaOrigem.addEventListener('change', async function() {
                const empresaId = this.value;
                if (selectSetorOrigem) {
                    selectSetorOrigem.innerHTML = '<option value="">Carregando setores...</option>';
                    containerFuncionarios.innerHTML = '<span class="text-muted small">Carregando colaboradores...</span>';
                    
                    try {
                        const setoresSnapshot = await db.collection('setores').get();

                        if (setoresSnapshot.empty) {
                            selectSetorOrigem.innerHTML = '<option value="">Nenhum setor cadastrado</option>';
                        } else {
                            selectSetorOrigem.innerHTML = '<option value="">Selecione o setor...</option>';
                            const setoresDocs = setoresSnapshot.docs.sort((a, b) => {
                                const descA = a.data().descricao || '';
                                const descB = b.data().descricao || '';
                                return descA.localeCompare(descB);
                            });
                            setoresDocs.forEach(doc => {
                                selectSetorOrigem.innerHTML += `<option value="${doc.data().descricao}">${doc.data().descricao}</option>`;
                            });
                        }
                        
                        // Atualiza a listagem de funcionários apenas para a empresa selecionada
                        atualizarListaFuncionariosLote();
                    } catch (error) {
                        console.error('Erro ao buscar setores origem:', error);
                        selectSetorOrigem.innerHTML = '<option value="">Erro ao carregar setores</option>';
                    }
                }
            });
            selectEmpresaOrigem.__boundLoteOrigem = true;
        }

        // Evento change do Setor de Origem
        if (selectSetorOrigem && !selectSetorOrigem.__boundLoteOrigemSetor) {
            selectSetorOrigem.addEventListener('change', atualizarListaFuncionariosLote);
            selectSetorOrigem.__boundLoteOrigemSetor = true;
        }

        // Evento change da Empresa de Destino
        if (selectEmpresaDestino && !selectEmpresaDestino.__boundLoteDestino) {
            selectEmpresaDestino.addEventListener('change', async function() {
                const empresaId = this.value;
                if (selectSetorDestino) {
                    selectSetorDestino.innerHTML = '<option value="">Carregando setores...</option>';
                    try {
                        const setoresSnapshot = await db.collection('setores').get();

                        if (setoresSnapshot.empty) {
                            selectSetorDestino.innerHTML = '<option value="">Nenhum setor cadastrado</option>';
                            return;
                        }

                        selectSetorDestino.innerHTML = '<option value="">Selecione...</option>';
                        const setoresDocs = setoresSnapshot.docs.sort((a, b) => {
                            const descA = a.data().descricao || '';
                            const descB = b.data().descricao || '';
                            return descA.localeCompare(descB);
                        });
                        setoresDocs.forEach(doc => {
                            selectSetorDestino.innerHTML += `<option value="${doc.data().descricao}">${doc.data().descricao}</option>`;
                        });
                    } catch (error) {
                        console.error('Erro ao buscar setores destino:', error);
                        selectSetorDestino.innerHTML = '<option value="">Erro ao carregar setores</option>';
                    }
                }
            });
            selectEmpresaDestino.__boundLoteDestino = true;
        }

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modalTransferenciaLote'));
        modal.show();
    } catch (error) {
        console.error('Erro ao abrir modal de transferência em lote:', error);
        mostrarMensagem('Erro ao carregar dados de transferência', 'error');
    }
}

function atualizarListaFuncionariosLote() {
    const deEmpresa = document.getElementById('lote-empresa-origem').value;
    const deSetor = document.getElementById('lote-setor-origem').value;
    const container = document.getElementById('lote-lista-funcionarios');
    const countSpan = document.getElementById('lote-count-selecionados');

    if (countSpan) countSpan.innerText = '0';
    if (!deEmpresa) {
        container.innerHTML = '<span class="text-muted small">Selecione a empresa de origem para carregar os colaboradores...</span>';
        return;
    }

    db.collection('funcionarios')
        .where('empresaId', '==', deEmpresa)
        .where('status', '==', 'Ativo')
        .get()
        .then(snapshot => {
            let filtrados = [];
            snapshot.forEach(doc => {
                const f = doc.data();
                f.id = doc.id;
                // Filtrar por setor se um setor foi escolhido
                if (!deSetor || f.setor === deSetor) {
                    filtrados.push(f);
                }
            });

            // Ordenar alfabeticamente
            filtrados.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

            if (filtrados.length === 0) {
                container.innerHTML = '<span class="text-muted small">Nenhum colaborador ativo encontrado.</span>';
                return;
            }

            let html = `
                <div class="form-check mb-2 pb-2 border-bottom">
                    <input class="form-check-input" type="checkbox" id="lote-select-all-modal" style="cursor: pointer;">
                    <label class="form-check-label fw-bold text-dark" for="lote-select-all-modal" style="cursor: pointer;">Selecionar Todos (${filtrados.length})</label>
                </div>
            `;

            filtrados.forEach(f => {
                html += `
                    <div class="form-check mb-1">
                        <input class="form-check-input check-lote-modal" type="checkbox" value="${f.id}" id="chk-lote-${f.id}" style="cursor: pointer;">
                        <label class="form-check-label text-secondary small" for="chk-lote-${f.id}" style="cursor: pointer;">${f.nome} (${f.cargo || 'Sem Cargo'})</label>
                    </div>
                `;
            });

            container.innerHTML = html;

            // Vincular evento de mudança nos checkboxes individuais
            const checkboxes = container.querySelectorAll('.check-lote-modal');
            checkboxes.forEach(cb => {
                cb.addEventListener('change', atualizarContadorSelecaoModal);
            });

            // Vincular evento no checkbox Selecionar Todos
            const selectAll = document.getElementById('lote-select-all-modal');
            if (selectAll) {
                selectAll.addEventListener('change', function() {
                    checkboxes.forEach(cb => {
                        cb.checked = selectAll.checked;
                    });
                    atualizarContadorSelecaoModal();
                });
            }
        })
        .catch(error => {
            console.error('Erro ao buscar funcionários para lote:', error);
            container.innerHTML = '<span class="text-danger small">Erro ao carregar colaboradores.</span>';
        });
}

async function confirmarTransferenciaLote() {
    const checkedBoxes = document.querySelectorAll('.check-lote-modal:checked');
    if (checkedBoxes.length === 0) {
        mostrarMensagem('Nenhum colaborador selecionado na lista de origem.', 'warning');
        return;
    }

    const empresaId = document.getElementById('lote-empresa-destino').value;
    const sector = document.getElementById('lote-setor-destino').value;

    if (!empresaId || !sector) {
        mostrarMensagem('Por favor, selecione a Empresa e o Setor de destino.', 'warning');
        return;
    }

    try {
        mostrarMensagem('Transferindo colaboradores... Por favor, aguarde.', 'info');

        const batch = db.batch();
        checkedBoxes.forEach(cb => {
            const funcId = cb.value;
            const ref = db.collection('funcionarios').doc(funcId);
            batch.update(ref, {
                empresaId: empresaId,
                setor: sector,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        });

        await batch.commit();

        const modal = bootstrap.Modal.getInstance(document.getElementById('modalTransferenciaLote'));
        if (modal) modal.hide();

        mostrarMensagem(`${checkedBoxes.length} colaboradores transferidos com sucesso!`, 'success');
        
        // Recarregar a listagem principal
        await carregarFuncionarios();
    } catch (error) {
        console.error('Erro ao transferir em lote:', error);
        mostrarMensagem('Erro ao realizar transferência em lote', 'error');
    }
}

// --- MBTI MODULE ---
async function carregarMBTIFuncionario(funcionarioId) {
    const container = document.getElementById('funcionario-mbti-resultado');
    if(!container) return;
    
    try {
        const doc = await db.collection('funcionarios').doc(funcionarioId).get();
        const data = doc.data();
        if(data && data.mbti) {
            container.innerHTML = `
                <div class="d-flex flex-column">
                    <span class="badge bg-primary fs-6 mb-1 align-self-start">${data.mbti.tipo}</span>
                    <strong class="text-dark">${data.mbti.titulo}</strong>
                    <span class="text-muted small">${data.mbti.grupo}</span>
                    <button class="btn btn-sm btn-outline-info mt-2 align-self-start" onclick="abrirGuiaMBTI('${data.mbti.tipo}')">
                        <i class="fas fa-brain me-1"></i> Como trabalhar com este perfil
                    </button>
                </div>
            `;
        } else {
            container.innerHTML = `<span class="text-muted fst-italic">Teste MBTI ainda não realizado.</span>`;
        }
    } catch(e) {
        console.error("Erro ao carregar MBTI", e);
    }
}

function iniciarMBTIFuncionario() {
    const form = document.getElementById('form-funcionario');
    if(!form || !form.dataset.funcionarioId) {
        if(typeof mostrarMensagem === 'function') {
            mostrarMensagem('Salve o funcionário primeiro.', 'warning');
        } else {
            alert('Salve o funcionário primeiro.');
        }
        return;
    }
    const id = form.dataset.funcionarioId;
    
    if(typeof abrirModalMBTI === 'function') {
        abrirModalMBTI(id, 'funcionario');
    } else {
        console.error('Função abrirModalMBTI não encontrada. Verifique se o script mbti.js está carregado.');
    }
}

// ==========================================
// FUNÇÕES DE HISTÓRICO (MIGRAÇÃO TEOREMA)
// ==========================================
async function carregarHistoricoTeorema(funcionarioId, isImportadoTeorema) {
    const tabHistorico = document.getElementById('historico-teorema-tab');
    console.log("carregarHistoricoTeorema chamado para ID:", funcionarioId, "isImportadoTeorema:", isImportadoTeorema);
    
    if (!tabHistorico) {
        console.error("ERRO: Aba historico-teorema-tab não encontrada no HTML!");
        return;
    }

    // Para debug, vamos forçar a exibição independentemente do flag
    const navItem = tabHistorico.closest('.nav-item');
    if (navItem) {
        navItem.style.display = isImportadoTeorema ? 'block' : 'none';
    } else {
        tabHistorico.style.display = isImportadoTeorema ? 'block' : 'none';
    }
    
    // Se não for importado, nem tenta carregar os dados
    if (!isImportadoTeorema) return;

    const divSalarial = document.getElementById('historico-salarial-container');
    const divFerias = document.getElementById('historico-ferias-container');
    const divFolha = document.getElementById('historico-folha-container');

    divSalarial.innerHTML = '<div class="text-center text-muted small py-2">Carregando...</div>';
    divFerias.innerHTML = '<div class="text-center text-muted small py-2">Carregando...</div>';
    divFolha.innerHTML = '<div class="text-center text-muted small py-2">Carregando...</div>';

    try {
        // 1. Carregar Evolução Salarial
        const salariosSnap = await db.collection('funcionarios').doc(funcionarioId).collection('historico_salarial').orderBy('data', 'desc').get();
        if (salariosSnap.empty) {
            divSalarial.innerHTML = '<div class="text-center text-muted small py-2">Nenhum histórico salarial encontrado.</div>';
        } else {
            const motivos = {
                '01': 'Admissão',
                '02': 'Transferência',
                '03': 'Dissídio',
                '07': 'Acordo Coletivo',
                '08': 'Reenquadramento / Mérito'
            };
            let html = '<ul class="list-group list-group-flush small">';
            salariosSnap.forEach(doc => {
                const s = doc.data();
                let dataFormatada = 'Data não informada';
                if (s.data) {
                    // Previne o bug de fuso horário (-3h voltando um dia) forçando meio-dia ou splitando a string
                    const dataStr = String(s.data).includes('T') ? String(s.data).split('T')[0] : String(s.data);
                    const [ano, mes, dia] = dataStr.split('-');
                    dataFormatada = `${dia}/${mes}/${ano}`;
                }
                
                const valorFormatado = s.salario ? parseFloat(s.salario).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00';
                const descMotivo = s.motivo ? (motivos[s.motivo] || `Cód. ${s.motivo}`) : '';
                html += `<li class="list-group-item d-flex justify-content-between align-items-center p-2">
                    <div><strong>${dataFormatada}</strong><br><span class="text-muted" style="font-size: 0.8em;">${descMotivo}</span></div>
                    <span class="badge bg-success rounded-pill">${valorFormatado}</span>
                </li>`;
            });
            html += '</ul>';
            divSalarial.innerHTML = html;
        }

        // 2. Carregar Férias
        const feriasSnap = await db.collection('funcionarios').doc(funcionarioId).collection('historico_ferias').orderBy('dataInicio', 'desc').get();
        if (feriasSnap.empty) {
            divFerias.innerHTML = '<div class="text-center text-muted small py-2">Nenhum histórico de férias encontrado.</div>';
        } else {
            let html = '<ul class="list-group list-group-flush small">';
            feriasSnap.forEach(doc => {
                const f = doc.data();
                
                let dataInicio = '-';
                if (f.dataInicio) {
                    const dtStr = String(f.dataInicio).includes('T') ? String(f.dataInicio).split('T')[0] : String(f.dataInicio);
                    const [a, m, d] = dtStr.split('-');
                    dataInicio = `${d}/${m}/${a}`;
                }
                
                let dataFim = '-';
                if (f.dataFim) {
                    const dtStr = String(f.dataFim).includes('T') ? String(f.dataFim).split('T')[0] : String(f.dataFim);
                    const [a, m, d] = dtStr.split('-');
                    dataFim = `${d}/${m}/${a}`;
                }

                html += `<li class="list-group-item d-flex justify-content-between align-items-center p-2">
                    <div>Início: <strong>${dataInicio}</strong><br>Fim: <strong>${dataFim}</strong></div>
                    <span class="badge bg-info text-dark rounded-pill">${f.diasGozados} dias</span>
                </li>`;
            });
            html += '</ul>';
            divFerias.innerHTML = html;
        }

        // 3. Carregar Movimentações Financeiras (Folha)
        const folhaSnap = await db.collection('lancamentos_financeiros')
            .where('funcionarioId', '==', funcionarioId)
            .where('origem', '==', 'Teorema')
            .get();

        if (folhaSnap.empty) {
            divFolha.innerHTML = '<div class="text-center text-muted small py-2">Nenhum lançamento de folha encontrado.</div>';
        } else {
            // Extrair e ordenar na memória para evitar necessidade de índice composto
            let lancamentos = [];
            folhaSnap.forEach(doc => lancamentos.push(doc.data()));
            
            lancamentos.sort((a, b) => {
                const anoA = a.ano || 0;
                const anoB = b.ano || 0;
                const mesA = a.mes || 0;
                const mesB = b.mes || 0;
                if (anoA !== anoB) return anoB - anoA;
                return mesB - mesA;
            });

            // Agrupar por Ano/Mes
            const agrupado = {};
            lancamentos.forEach(m => {
                const mes = m.mes ? m.mes.toString().padStart(2, '0') : '00';
                const ano = m.ano || '0000';
                const chave = `${mes}/${ano}`;
                if (!agrupado[chave]) agrupado[chave] = [];
                agrupado[chave].push(m);
            });

            let html = '<div class="accordion accordion-flush" id="accordionHistoricoFolha">';
            let i = 0;
            for (const [competencia, movs] of Object.entries(agrupado)) {
                const idCollapse = `collapseFolha${i}`;
                let total = 0;
                
                let tbody = '';
                movs.forEach(m => {
                    const valorFormatado = parseFloat(m.valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                    total += parseFloat(m.valor || 0);
                    tbody += `<tr>
                        <td><span class="badge bg-secondary">${m.verbaCodigo || ''}</span></td>
                        <td>${m.referencia || ''}</td>
                        <td class="text-end">${valorFormatado}</td>
                    </tr>`;
                });
                
                html += `
                <div class="accordion-item border-0 bg-transparent">
                    <h2 class="accordion-header position-relative" style="z-index: ${999 - i};">
                        <button class="accordion-button collapsed py-2 px-3 bg-white border rounded mb-1 shadow-sm" type="button" data-bs-toggle="collapse" data-bs-target="#${idCollapse}">
                            <strong>Competência: ${competencia}</strong>
                        </button>
                        <div class="dropdown position-absolute top-50 end-0 translate-middle-y me-5" style="margin-right: 30px !important;">
                            <button class="btn btn-sm btn-primary dropdown-toggle" type="button" data-bs-toggle="dropdown" onclick="event.stopPropagation()">
                                <i class="fas fa-file-invoice-dollar me-1"></i> Holerite
                            </button>
                            <ul class="dropdown-menu dropdown-menu-end shadow">
                                <li><a class="dropdown-item" href="#" onclick="abrirHolerite('${funcionarioId}', '${competencia}', '2', event)"><i class="fas fa-money-check-alt me-2 text-primary"></i>Adiantamento (Vale)</a></li>
                                <li><a class="dropdown-item" href="#" onclick="abrirHolerite('${funcionarioId}', '${competencia}', '1', event)"><i class="fas fa-file-invoice-dollar me-2 text-success"></i>Folha Mensal</a></li>
                                <li><hr class="dropdown-divider"></li>
                                <li><a class="dropdown-item" href="#" onclick="abrirHolerite('${funcionarioId}', '${competencia}', 'todos', event)"><i class="fas fa-layer-group me-2 text-secondary"></i>Visualizar Ambos</a></li>
                            </ul>
                        </div>
                    </h2>
                    <div id="${idCollapse}" class="accordion-collapse collapse" data-bs-parent="#accordionHistoricoFolha">
                        <div class="accordion-body p-2 bg-white border rounded mb-2">
                            <table class="table table-sm table-hover mb-0" style="font-size: 0.85em;">
                                <thead>
                                    <tr>
                                        <th>Verba</th>
                                        <th>Ref.</th>
                                        <th class="text-end">Valor</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${tbody}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>`;
                i++;
            }
            html += '</div>';
            divFolha.innerHTML = html;
        }

    } catch (error) {
        console.error('Erro ao carregar histórico do Teorema:', error);
        divSalarial.innerHTML = '<div class="text-danger small p-2">Erro ao carregar.</div>';
        divFerias.innerHTML = '<div class="text-danger small p-2">Erro ao carregar.</div>';
        divFolha.innerHTML = '<div class="text-danger small p-2">Erro ao carregar.</div>';
    }
}

window.imprimirHoleriteEspecifico = function(tc) {
    if (tc === 'todos') {
        document.querySelectorAll('.holerite-container').forEach(el => {
            el.style.display = 'block';
        });
        window.print();
        return;
    }
    
    document.querySelectorAll('.holerite-container').forEach(el => {
        if (el.dataset.tc === String(tc)) {
            el.style.display = 'block';
        } else {
            el.style.display = 'none';
        }
    });
    
    window.print();
    
    // Restaurar a visualização após imprimir
    setTimeout(() => {
        document.querySelectorAll('.holerite-container').forEach(el => {
            el.style.display = 'block';
        });
    }, 500);
};

window.abrirHolerite = async function(funcionarioId, competencia, tcFiltro, event) {
    if (typeof tcFiltro === 'object') {
        event = tcFiltro;
        tcFiltro = 'todos';
    }
    
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }

    // Modal Dinâmico
    let modalEl = document.getElementById('modalHolerite');
    if (!modalEl) {
        document.body.insertAdjacentHTML('beforeend', `
            <div class="modal fade" id="modalHolerite" tabindex="-1" aria-hidden="true" style="z-index: 1060;">
                <div class="modal-dialog modal-lg">
                    <div class="modal-content">
                        <div class="modal-header bg-light">
                            <h5 class="modal-title text-primary"><i class="fas fa-file-invoice-dollar me-2"></i> Recibo de Pagamento - <span id="holeriteCompetencia"></span></h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                        </div>
                        <div class="modal-body p-0">
                            <div id="holeriteConteudo" class="p-3">
                                <div class="text-center my-3"><div class="spinner-border text-primary" role="status"></div></div>
                            </div>
                        </div>
                        <div class="modal-footer bg-light py-2" id="modalHoleriteFooter">
                            <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Fechar</button>
                            <button type="button" class="btn btn-sm btn-primary" onclick="window.print()"><i class="fas fa-print me-1"></i> Imprimir</button>
                        </div>
                    </div>
                </div>
            </div>
        `);
        modalEl = document.getElementById('modalHolerite');
    }

    const modal = new bootstrap.Modal(modalEl);
    document.getElementById('holeriteCompetencia').innerText = competencia;
    const container = document.getElementById('holeriteConteudo');
    container.innerHTML = '<div class="text-center my-4"><div class="spinner-border text-primary" role="status"></div><p class="mt-2 text-muted">Carregando dados da folha...</p></div>';
    
    modal.show();

    try {
        const [mesStr, anoStr] = competencia.split('/');
        
        // Buscar nome do colaborador
        let funcNome = 'Colaborador não identificado';
        let funcSetor = 'Não informado';
        let funcCargo = 'Não informado';
        let funcSalario = 0;
        let funcCpf = '';
        let funcMatricula = '';
        let funcAdmissao = '';
        
        const funcSnap = await db.collection('funcionarios').doc(funcionarioId).get();
        if (funcSnap.exists) {
            const fd = funcSnap.data();
            funcNome = fd.nome || funcNome;
            funcSetor = fd.setor || funcSetor;
            funcCargo = fd.cargo || funcCargo;
            funcSalario = parseFloat(fd.salarioBase || fd.salario || 0);
            funcCpf = fd.cpf || '';
            funcMatricula = fd.matricula || '';
            
            if (fd.dataAdmissao) {
                 funcAdmissao = fd.dataAdmissao; 
                 if (typeof funcAdmissao === 'string' && funcAdmissao.includes('-')) {
                     const [a,m,d] = funcAdmissao.split('-');
                     funcAdmissao = `${d}/${m}/${a}`;
                 } else if (typeof funcAdmissao === 'object' && funcAdmissao.toDate) {
                     const d = funcAdmissao.toDate();
                     funcAdmissao = d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
                 } else if (typeof funcAdmissao === 'object' && funcAdmissao instanceof Date) {
                     funcAdmissao = funcAdmissao.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
                 }
            }
        }

        // Buscar lançamentos dessa competência
        const folhaSnap = await db.collection('lancamentos_financeiros')
            .where('funcionarioId', '==', funcionarioId)
            .where('origem', '==', 'Teorema')
            .get();

        const movsMes = [];
        folhaSnap.forEach(doc => {
            const m = doc.data();
            const mMes = m.mes ? m.mes.toString().padStart(2, '0') : '00';
            const mAno = m.ano ? m.ano.toString() : '0000';
            if (mMes === mesStr && mAno === anoStr) {
                movsMes.push(m);
            }
        });

        // Buscar todas as verbas ativas para cruzar descrições e tipos
        const verbasSnap = await db.collection('verbas').get();
        const verbasMap = {};
        verbasSnap.forEach(doc => {
            const v = doc.data();
            verbasMap[v.codigo] = v;
        });

        // Lógica de agrupamento inteligente:
        // Função auxiliar para identificar qualquer verba de pagamento de Adiantamento
        const ehVerbaAdiantamento = (cod) => {
            const vInfo = verbasMap[cod] || {};
            const desc = (vInfo.descricao || '').toUpperCase();
            return cod === '0060' || cod === '0211' || cod === '0056' || cod === '0067' || 
                   (desc.includes('ADIANTAMENTO') && cod !== '0003' && cod !== '0198' && vInfo.tipo !== 'D');
        };

        const temAdiantamento = movsMes.some(m => ehVerbaAdiantamento(m.verbaCodigo));
        
        // Verifica se o lote tem características de Folha Mensal (INSS, Desconto de Vale, Salário Base, etc)
        const temFolhaMensal = movsMes.some(m => {
            const cod = m.verbaCodigo;
            const desc = ((verbasMap[cod] || {}).descricao || '').toUpperCase();
            return cod === '0001' || cod === '0003' || cod === '0212' || desc.includes('INSS');
        });

        const grupos = {};
        movsMes.forEach(m => {
            let tcRaw = m.tipoCalculo ? String(m.tipoCalculo).toLowerCase() : '1';
            let tc = '1'; // Default Folha

            if (tcRaw === '11' || tcRaw.includes('folha')) tc = '1';
            if (tcRaw === '2' || tcRaw === '12' || tcRaw.includes('adiant') || tcRaw.includes('vale')) tc = '2';
            if (tcRaw === '3' || tcRaw === '13' || tcRaw.includes('férias') || tcRaw.includes('ferias')) tc = '3';
            if (tcRaw === '4' || tcRaw === '14' || tcRaw.includes('13') || tcRaw.includes('décimo')) tc = '4';
            
            if (temAdiantamento && !temFolhaMensal) {
                tc = '2'; // Força tudo pro Adiantamento se for uma importação isolada de vale
            } else if (ehVerbaAdiantamento(m.verbaCodigo)) {
                tc = '2'; // Força apenas as verbas de Adiantamento se estiverem misturadas
            }

            if (!grupos[tc]) {
                grupos[tc] = {
                    movs: [],
                    bases: { inss: 0, fgts: 0, fgtsMes: 0, irrf: 0 }
                };
            }
            grupos[tc].movs.push(m);
            grupos[tc].bases.inss = m.baseINSS > 0 ? m.baseINSS : grupos[tc].bases.inss;
            grupos[tc].bases.fgts = m.baseFGTS > 0 ? m.baseFGTS : grupos[tc].bases.fgts;
            grupos[tc].bases.fgtsMes = m.fgtsMes > 0 ? m.fgtsMes : grupos[tc].bases.fgtsMes;
            grupos[tc].bases.irrf = m.baseIRRF > 0 ? m.baseIRRF : grupos[tc].bases.irrf;
        });

        let htmlFinal = `
            <style>
                .holerite-container { 
                    page-break-after: always; 
                    margin-bottom: 40px; 
                    background: #fff;
                    border-radius: 12px;
                    box-shadow: 0 4px 20px rgba(0,0,0,0.05);
                    overflow: hidden;
                    border: 1px solid #eaeaea;
                    font-family: 'Inter', system-ui, -apple-system, sans-serif;
                }
                .holerite-container:last-child { page-break-after: auto; margin-bottom: 0; }
                
                .holerite-header {
                    background: linear-gradient(135deg, #1e293b 0%, #334155 100%);
                    color: white;
                    padding: 20px;
                }
                .holerite-header strong { color: #cbd5e1; font-weight: 500; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px;}
                .holerite-header .info-text { font-size: 1.1rem; font-weight: 600; margin-top: 4px; }
                
                .holerite-table th { 
                    background-color: #f1f5f9; 
                    color: #475569;
                    font-weight: 600;
                    text-transform: uppercase;
                    font-size: 0.75rem;
                    letter-spacing: 0.5px;
                    border-bottom: 2px solid #e2e8f0; 
                    padding: 12px 16px;
                }
                .holerite-table td { 
                    padding: 10px 16px; 
                    font-size: 0.9rem; 
                    border-bottom: 1px solid #f1f5f9; 
                    color: #334155;
                }
                .holerite-table tr:hover td { background-color: #f8fafc; }
                
                .totais-row td {
                    background-color: #f8fafc;
                    border-top: 2px solid #e2e8f0;
                    padding: 16px;
                }
                .liquido-row td {
                    background-color: #0ea5e9;
                    color: white;
                    padding: 16px;
                    border: none;
                }
                .liquido-value {
                    font-size: 1.25rem;
                    font-weight: 700;
                    letter-spacing: 0.5px;
                }
                
                .bases-footer {
                    background-color: #f8fafc;
                    border-top: 1px solid #e2e8f0;
                    padding: 16px 20px;
                }
                .base-item {
                    border-right: 1px solid #e2e8f0;
                }
                .base-item:last-child { border-right: none; }
                .base-label {
                    font-size: 0.7rem;
                    text-transform: uppercase;
                    color: #64748b;
                    font-weight: 600;
                    letter-spacing: 0.5px;
                    margin-bottom: 4px;
                }
                .base-value {
                    font-size: 1rem;
                    color: #0f172a;
                    font-weight: 600;
                }

                @media print {
                    body * { visibility: hidden; }
                    #modalHolerite, #modalHolerite * { visibility: visible; }
                    #modalHolerite { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; margin: 0 !important; }
                    #modalHolerite .modal-dialog { width: 100%; max-width: 100%; margin: 0; padding: 0; }
                    #modalHolerite .modal-content { border: none; box-shadow: none; }
                    .modal-header, .modal-footer { display: none !important; }
                    
                    .holerite-container { box-shadow: none; border: 1px solid #000; border-radius: 0; page-break-inside: avoid; }
                    .holerite-header { background: #fff !important; color: #000 !important; border-bottom: 2px solid #000; }
                    .holerite-header strong, .holerite-header .info-text { color: #000 !important; }
                    .holerite-header .badge { color: #000 !important; background: transparent !important; border: 1px solid #000; }
                    
                    .holerite-table th { background: #fff !important; color: #000 !important; border-bottom: 2px solid #000 !important; }
                    .holerite-table td { color: #000 !important; border-bottom: 1px solid #000 !important; }
                    
                    .totais-row td { background: #fff !important; color: #000 !important; border-top: 2px solid #000 !important; }
                    .liquido-row td { background: #fff !important; color: #000 !important; border-top: 1px solid #000 !important; border-bottom: none !important;}
                    
                    .bases-footer { background: #fff !important; color: #000 !important; border-top: 2px solid #000 !important; }
                    .base-item { border-right: 1px solid #000 !important; }
                    .base-label, .base-value { color: #000 !important; }
                    
                    /* Força o background print do browser se ativado */
                    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                }
            </style>
        `;

        const tiposOrdenados = Object.keys(grupos).sort();
        let tiposFiltrados = tiposOrdenados;
        
        if (tcFiltro && tcFiltro !== 'todos') {
            tiposFiltrados = tiposOrdenados.filter(tc => String(tc) === String(tcFiltro));
        }

        if (tiposFiltrados.length === 0) {
            let verbasEncontradas = movsMes.map(m => {
                const d = ((verbasMap[m.verbaCodigo] || {}).descricao || '');
                return `[${m.verbaCodigo}] ${d}`;
            }).join('<br>');
            
            htmlFinal += `
                <div class="alert alert-warning m-3">
                    <i class="fas fa-exclamation-triangle me-2"></i> O tipo de holerite selecionado não possui verbas processadas nesta competência.<br><br>
                    <strong>Verbas encontradas no banco de dados para este mês:</strong><br>
                    ${verbasEncontradas || 'Nenhuma verba encontrada. (Você já importou este arquivo?)'}
                </div>`;
        }

        tiposFiltrados.forEach(tc => {
            const g = grupos[tc];
            let listaProventos = '';
            let listaDescontos = '';
            let listaBases = '';
            let totalProventos = 0;
            let totalDescontos = 0;

            // Cálculo Automático de Bases (caso o ERP não tenha enviado nos campos nativos)
            if (g.bases.inss === 0 && tc === '1') {
                let baseIncidente = 0;
                let descontoINSS = 0;
                
                g.movs.forEach(m => {
                    const cod = m.verbaCodigo;
                    const v = parseFloat(m.valor || 0);
                    const desc = ((verbasMap[cod] || {}).descricao || '').toUpperCase();
                    
                    if (cod === '0011') g.bases.fgtsMes += v;
                    if (cod === '0005' || cod === '0212' || (m.natureza === 'D' && desc.includes('INSS'))) descontoINSS += v;
                    if (m.natureza === 'V' && !['0060', '0211', '0056', '0067', '0296', '0008', '0203'].includes(cod) && !desc.includes('ADIANTAMENTO')) baseIncidente += v;
                });
                g.bases.inss = baseIncidente;
                g.bases.fgts = baseIncidente;
                g.bases.irrf = baseIncidente - descontoINSS;
            }

            // Dicionário de apelidos para abreviar descrições muito longas
            const apelidosVerbas = {
                '0049': 'REFLEXO DSR S/ HORAS',
                '0008': 'ARRED. ATUAL',
                '0007': 'ARRED. ANTERIOR',
                '0201': 'FALTAS INJUST. (HRS)',
                '0060': 'ADTO. DE SALÁRIO',
                '0003': 'ADTO. DE SALÁRIO'
            };

            // Ordenar por código numérico para garantir a ordem crescente
            g.movs.sort((a, b) => {
                const codA = parseInt(a.verbaCodigo) || 0;
                const codB = parseInt(b.verbaCodigo) || 0;
                return codA - codB;
            });

            // Construir as linhas da tabela unificada
            g.movs.forEach(m => {
                const cod = m.verbaCodigo;
                
                // Ocultar Saldo VR Liberado (0296) da Folha Mensal
                if ((tc === '1' || String(tc) === '11') && cod === '0296') return;

                const valor = parseFloat(m.valor || 0);
                const verbaInfo = verbasMap[cod] || {};
                let desc = verbaInfo.descricao || `Verba ${cod}`;
                
                // Aplicar o apelido se existir
                if (apelidosVerbas[cod]) {
                    desc = apelidosVerbas[cod];
                }
                
                let tipo = 'Base';
                if (m.natureza === 'V') tipo = 'Provento';
                if (m.natureza === 'D') tipo = 'Desconto';
                if (ehVerbaAdiantamento(cod)) tipo = 'Provento';
                if (cod === '0003' || cod === '0198' || (verbaInfo.tipo === 'D' && desc.toUpperCase().includes('ADIANTAMENTO'))) tipo = 'Desconto';
                
                // Remover o return de ignorar bases com valor 0 se quisermos listar, ou manter. Vamos mostrar bases se tiverem valor.
                if (tipo === 'Base' && valor === 0) return;

                const tr = `
                    <tr>
                        <td class="text-center py-0">${cod}</td>
                        <td class="py-0 text-truncate" title="${desc}">${desc}</td>
                        <td class="text-center py-0">${m.referencia || ''}</td>
                        <td class="text-end py-0">${tipo === 'Provento' ? valor.toLocaleString('pt-BR', {minimumFractionDigits: 2}) : ''}</td>
                        <td class="text-end py-0">${tipo === 'Desconto' ? valor.toLocaleString('pt-BR', {minimumFractionDigits: 2}) : ''}</td>
                        <td class="text-end py-0 text-muted">${tipo === 'Base' ? valor.toLocaleString('pt-BR', {minimumFractionDigits: 2}) : ''}</td>
                    </tr>
                `;

                if (tipo === 'Desconto') {
                    listaDescontos += tr; // reaproveitando a variável para ir juntando tudo
                    totalDescontos += valor;
                } else if (tipo === 'Provento') {
                    listaProventos += tr;
                    totalProventos += valor; 
                } else {
                    listaBases += tr;
                }
            });

            // Re-injetar bases calculadas se necessário na lista principal para que apareçam na coluna de bases
            if (tc === '1' || String(tc) === '11') {
                listaBases += `
                    <tr><td class="text-center py-0 text-muted">-</td><td class="py-0 text-muted">BASE INSS</td><td class="text-center py-0"></td><td class="text-end py-0"></td><td class="text-end py-0"></td><td class="text-end py-0 text-muted">${g.bases.inss.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td></tr>
                    <tr><td class="text-center py-0 text-muted">-</td><td class="py-0 text-muted">BASE FGTS</td><td class="text-center py-0"></td><td class="text-end py-0"></td><td class="text-end py-0"></td><td class="text-end py-0 text-muted">${g.bases.fgts.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td></tr>
                    <tr><td class="text-center py-0 text-muted">-</td><td class="py-0 text-muted">FGTS DO MÊS</td><td class="text-center py-0"></td><td class="text-end py-0"></td><td class="text-end py-0"></td><td class="text-end py-0 text-muted">${g.bases.fgtsMes.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td></tr>
                    <tr><td class="text-center py-0 text-muted">-</td><td class="py-0 text-muted">BASE IRRF</td><td class="text-center py-0"></td><td class="text-end py-0"></td><td class="text-end py-0"></td><td class="text-end py-0 text-muted">${g.bases.irrf.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td></tr>
                `;
            }

            const liquido = totalProventos - totalDescontos;
            
            let descTipoCalculo = 'Folha Mensal';
            if (String(tc) === '2') descTipoCalculo = 'Adiantamento (Vale)';
            if (String(tc) === '3') descTipoCalculo = 'Férias';
            if (String(tc) === '4') descTipoCalculo = '13º Salário';

            const watermark = tc === '2' ? '<div class="watermark-adiantamento" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-45deg); font-size: 6rem; color: rgba(0,0,0,0.03); z-index: 0; pointer-events: none; font-weight: bold; text-transform: uppercase; white-space: nowrap;">ADIANTAMENTO</div>' : '';

            // Tabela unificada juntando proventos, descontos e bases visíveis
            const linhasTabela = listaProventos + listaDescontos + listaBases;

            htmlFinal += `
                <div class="holerite-page bg-white position-relative" style="page-break-inside: avoid; border: 1px solid #000; padding: 2px; margin-bottom: 20px;">
                    ${watermark}
                    
                    <!-- Cabeçalho Principal -->
                    <div class="d-flex border-bottom border-dark">
                        <div class="p-2 flex-grow-1 border-end border-dark">
                            <h6 class="mb-0 fw-bold text-uppercase" style="font-size: 0.85rem;">CALÇADOS CRIVAL LTDA</h6>
                            <div style="font-size: 0.7rem;">CNPJ: -</div>
                        </div>
                        <div class="p-2 text-center" style="min-width: 250px;">
                            <h6 class="mb-0 fw-bold text-uppercase" style="font-size: 0.85rem;">Recibo de Pagamento de Salário</h6>
                            <div style="font-size: 0.75rem;">Referência: <strong>${competencia}</strong> <span class="ms-1">(${descTipoCalculo})</span></div>
                        </div>
                    </div>
                    
                    <!-- Info Colaborador -->
                    <div class="p-1 border-bottom border-dark" style="font-size: 0.75rem;">
                        <div class="d-flex">
                            <div class="px-1" style="width: 10%;">Código<br><strong>${funcMatricula || '-'}</strong></div>
                            <div class="px-1 border-start border-dark" style="width: 50%;">Nome do Funcionário<br><strong>${funcNome}</strong></div>
                            <div class="px-1 border-start border-dark" style="width: 40%;">Cargo/Função<br><strong>${funcCargo}</strong></div>
                        </div>
                    </div>
                    <div class="p-1 border-bottom border-dark" style="font-size: 0.75rem;">
                        <div class="d-flex">
                            <div class="px-1" style="width: 40%;">Setor/Departamento<br><strong>${funcSetor}</strong></div>
                            <div class="px-1 border-start border-dark" style="width: 20%;">Admissão<br><strong>${funcAdmissao || '-'}</strong></div>
                            <div class="px-1 border-start border-dark" style="width: 20%;">CPF<br><strong>${funcCpf ? funcCpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '-'}</strong></div>
                            <div class="px-1 border-start border-dark" style="width: 20%;">Salário Base<br><strong>${funcSalario ? funcSalario.toLocaleString('pt-BR', {minimumFractionDigits: 2}) : '-'}</strong></div>
                        </div>
                    </div>
                    
                    <!-- Corpo da Tabela (Verbas) -->
                    <div style="min-height: 250px; display: flex; flex-direction: column;">
                        <table class="table table-sm table-borderless mb-0 flex-grow-1" style="font-size: 0.75rem; table-layout: fixed; width: 100%;">
                            <thead class="border-bottom border-dark">
                                <tr>
                                    <th style="width: 8%; padding-bottom: 2px;" class="text-center fw-normal">Cód.</th>
                                    <th style="width: 39%; padding-bottom: 2px;" class="fw-normal">Descrição</th>
                                    <th style="width: 8%; padding-bottom: 2px;" class="text-center fw-normal">Ref.</th>
                                    <th style="width: 15%; padding-bottom: 2px;" class="text-end fw-normal">Vencimentos</th>
                                    <th style="width: 15%; padding-bottom: 2px;" class="text-end fw-normal">Descontos</th>
                                    <th style="width: 15%; padding-bottom: 2px;" class="text-end fw-normal">Bases</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${linhasTabela}
                            </tbody>
                        </table>
                    </div>
                    
                    <!-- Rodapé da Tabela (Totais) -->
                    <div class="d-flex border-top border-bottom border-dark" style="font-size: 0.75rem;">
                        <div style="width: 56%;" class="border-end border-dark"></div>
                        <div style="width: 14%;" class="border-end border-dark text-end p-1">
                            <div>Total de Vencimentos</div>
                            <strong>${totalProventos.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div style="width: 14%;" class="border-end border-dark text-end p-1">
                            <div>Total de Descontos</div>
                            <strong>${totalDescontos.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div style="width: 16%;" class="text-end p-1">
                            <div>-</div>
                        </div>
                    </div>
                    
                    <div class="d-flex border-bottom border-dark" style="font-size: 0.75rem;">
                        <div style="width: 70%;" class="border-end border-dark text-end p-1 align-middle">
                            <span class="fw-bold">Valor Líquido >>></span>
                        </div>
                        <div style="width: 14%;" class="border-end border-dark text-end p-1">
                            <strong style="font-size: 0.9rem;">${liquido.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div style="width: 16%;" class="text-end p-1"></div>
                    </div>
                    
                    <!-- Quadro de Bases e Tributos (Última linha) -->
                    <div class="d-flex text-center" style="font-size: 0.7rem; background-color: #f8f9fa;">
                        <div class="flex-fill border-end border-dark p-1">
                            <div>Salário Base</div>
                            <strong>${funcSalario ? funcSalario.toLocaleString('pt-BR', {minimumFractionDigits: 2}) : '0,00'}</strong>
                        </div>
                        <div class="flex-fill border-end border-dark p-1">
                            <div>Sal. Contr. INSS</div>
                            <strong>${g.bases.inss.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div class="flex-fill border-end border-dark p-1">
                            <div>Base Cálc. FGTS</div>
                            <strong>${g.bases.fgts.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div class="flex-fill border-end border-dark p-1">
                            <div>FGTS do Mês</div>
                            <strong>${g.bases.fgtsMes.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div class="flex-fill border-end border-dark p-1">
                            <div>Base Cálc. IRRF</div>
                            <strong>${g.bases.irrf.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</strong>
                        </div>
                        <div class="flex-fill p-1">
                            <div>Faixa IRRF</div>
                            <strong>-</strong>
                        </div>
                    </div>
                </div>
            `;
        });

        if (tiposFiltrados.length === 0 && tiposOrdenados.length === 0) {
            htmlFinal += '<div class="alert alert-warning">Nenhum lançamento encontrado para esta competência.</div>';
        }

        container.innerHTML = htmlFinal;

        // Atualizar botões de impressão baseados no número de holerites renderizados
        const modalFooter = document.getElementById('modalHoleriteFooter');
        if (modalFooter) {
            let footerHtml = '<button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Fechar</button>';
            if (tiposFiltrados.length > 1) {
                tiposFiltrados.forEach(tc => {
                    const desc = tc === '2' ? 'Imp. Adiantamento' : (tc === '3' ? 'Imp. Férias' : (tc === '4' ? 'Imp. 13º' : 'Imp. Folha'));
                    footerHtml += `<button type="button" class="btn btn-sm btn-outline-primary" onclick="window.imprimirHoleriteEspecifico('${tc}')"><i class="fas fa-print me-1"></i> ${desc}</button>`;
                });
                footerHtml += `<button type="button" class="btn btn-sm btn-primary" onclick="window.imprimirHoleriteEspecifico('todos')"><i class="fas fa-print me-1"></i> Imprimir Todos</button>`;
            } else {
                footerHtml += `<button type="button" class="btn btn-sm btn-primary" onclick="window.print()"><i class="fas fa-print me-1"></i> Imprimir</button>`;
            }
            modalFooter.innerHTML = footerHtml;
        }

    } catch (error) {
        console.error(error);
        container.innerHTML = '<div class="alert alert-danger">Erro ao carregar holerite.</div>';
    }
};
