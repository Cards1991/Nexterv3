// c:/Users/RH - CALÇADOS CRIVAL/Desktop/Controle de Admissões e Demissões/sistema-rh/bkp/js/admin.js

async function inicializarAdmin() {
    await carregarUsuariosAdmin();
}

let todosUsuariosAdmin = [];

async function carregarUsuariosAdmin() {
    const tbody = document.getElementById('tabela-usuarios-admin');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="4" class="text-center p-5 text-muted"><i class="fas fa-spinner fa-spin fa-2x mb-3"></i><br>Carregando usuários...</td></tr>';

    try {
        const usersSnap = await db.collection('usuarios').get();
        if (usersSnap.empty) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-center p-5 text-muted">Nenhum usuário encontrado.</td></tr>';
            return;
        }

        todosUsuariosAdmin = [];
        usersSnap.forEach(doc => {
            todosUsuariosAdmin.push({ id: doc.id, ...doc.data() });
        });
        
        renderizarTabelaUsuariosAdmin(todosUsuariosAdmin);
    } catch (error) {
        console.error("Erro ao carregar usuários:", error);
        tbody.innerHTML = '<tr><td colspan="4" class="text-center p-5 text-danger">Erro ao carregar usuários.</td></tr>';
    }
}

function renderizarTabelaUsuariosAdmin(usuarios) {
    const tbody = document.getElementById('tabela-usuarios-admin');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    if (usuarios.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center p-5 text-muted">Nenhum usuário correspondente à pesquisa.</td></tr>';
        return;
    }

    usuarios.forEach(user => {
        const nome = user.nome || 'Usuário Indefinido';
        const iniciais = nome.substring(0, 2).toUpperCase();
        
        let permissoesHtml = '';
        if (user.permissoes?.isAdmin) {
            permissoesHtml += '<span class="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill me-1 mb-1 px-2 py-1"><i class="fas fa-crown me-1"></i>Admin Master</span>';
        } else if (user.permissoes?.isMecanicoAdmin) {
            permissoesHtml += '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill me-1 mb-1 px-2 py-1"><i class="fas fa-tools me-1"></i>Admin Mecânico</span>';
        } else if (user.permissoes?.isMecanico) {
            permissoesHtml += '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle rounded-pill me-1 mb-1 px-2 py-1">Mecânico</span>';
        } else {
            permissoesHtml += '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill me-1 mb-1 px-2 py-1">Padrão</span>';
        }

        const restricao = user.permissoes?.restricaoSetor 
            ? `<span class="badge bg-light text-dark border rounded-pill px-2 py-1"><i class="fas fa-lock me-1 text-warning"></i>${user.permissoes.restricaoSetor}</span>`
            : '<span class="text-muted small"><i class="fas fa-globe me-1"></i>Acesso Global</span>';

        const row = `
            <tr>
                <td>
                    <div class="d-flex align-items-center">
                        <div class="bg-primary text-white d-flex justify-content-center align-items-center rounded-circle me-3 shadow-sm" style="width: 42px; height: 42px; font-weight: 700; font-size: 1.1rem; background: linear-gradient(135deg, #0d6efd, #0dcaf0);">
                            ${iniciais}
                        </div>
                        <div>
                            <div class="fw-bold text-dark" style="font-size: 0.95rem;">${nome}</div>
                            <div class="text-muted small">${user.email}</div>
                        </div>
                    </div>
                </td>
                <td>
                    <div class="d-flex flex-wrap" style="max-width: 220px;">
                        ${permissoesHtml}
                    </div>
                </td>
                <td>${restricao}</td>
                <td class="text-end">
                    <div class="btn-group shadow-sm">
                        <button class="btn btn-sm btn-light border text-primary" title="Editar Permissões" onclick="abrirModalPermissoes('${user.id}')">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn btn-sm btn-light border text-info" title="Alterar Senha do Usuário (Administrador Total)" onclick="abrirModalAlterarSenhaUsuario('${user.id}')">
                            <i class="fas fa-user-lock"></i>
                        </button>
                        <button class="btn btn-sm btn-light border text-warning" title="Enviar E-mail de Redefinição de Senha" onclick="resetarSenhaUsuario('${user.email}')">
                            <i class="fas fa-key"></i>
                        </button>
                        <button class="btn btn-sm btn-light border text-danger" title="Excluir Usuário" onclick="excluirUsuario('${user.id}', '${user.email}')">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
        tbody.innerHTML += row;
    });
}

function filtrarUsuariosAdmin() {
    const termo = document.getElementById('pesquisa-usuario')?.value.toLowerCase() || '';
    const filtrados = todosUsuariosAdmin.filter(u => 
        (u.nome && u.nome.toLowerCase().includes(termo)) || 
        (u.email && u.email.toLowerCase().includes(termo))
    );
    renderizarTabelaUsuariosAdmin(filtrados);
}

async function abrirModalPermissoes(uid) {
    const userDoc = await db.collection('usuarios').doc(uid).get();
    if (!userDoc.exists) {
        mostrarMensagem('Usuário não encontrado.', 'error');
        return;
    }
    const userData = userDoc.data();
    const permissoes = userData.permissoes || {};

    document.getElementById('perm-user-uid').value = uid;
    document.getElementById('perm-user-email').textContent = userData.email;
    document.getElementById('perm-user-nome').value = userData.nome || '';
    document.getElementById('perm-is-admin').checked = permissoes.isAdmin || false;
    const permIsMecanicoEl = document.getElementById('perm-is-mecanico');
    if (permIsMecanicoEl) permIsMecanicoEl.checked = permissoes.isMecanico || false;
    const permIsMecanicoAdminEl = document.getElementById('perm-is-mecanico-admin');
    if (permIsMecanicoAdminEl) permIsMecanicoAdminEl.checked = permissoes.isMecanicoAdmin || false;
    const permPermitirEscavadorEl = document.getElementById('perm-permitir-escavador');
    if (permPermitirEscavadorEl) permPermitirEscavadorEl.checked = permissoes.permitirEscavador || false;
    const permAcessoAIEl = document.getElementById('perm-acesso-ai');
    if (permAcessoAIEl) permAcessoAIEl.checked = !!permissoes.acessoAI;
    const permHasIsoAccessEl = document.getElementById('perm-has-iso-access');
    if (permHasIsoAccessEl) permHasIsoAccessEl.checked = permissoes.hasIsoAccess !== false;

    // Popular seções
    const secoesContainer = document.getElementById('perm-secoes-container');
    secoesContainer.innerHTML = '';

    // Definição dos grupos de permissões
    const gruposPermissoes = {
        'Análise (Dashboards)': [
            'analise-rescisao', 'analise-pessoas', 'dashboard-atividades', 'dashboard-faltas',
            'dashboard-manutencao', 'frota-dashboard', 'juridico-dashboard', 'dp-horas-extras',
            'analise-epi', 'analise-custos'
        ],
        'Departamento Pessoal': [
            'funcionarios', 'admissao', 'demissao', 'painel-demitidos', 'alteracao-funcao',
            'dp-calculos', 'dp-horas-solicitacao', 'dp-horas-extras-lancamento', 'transferencia',
            'faltas', 'controle-disciplinar', 'gestao-sumidos', 'movimentacoes'
        ],
        'Saúde Ocupacional': [
            'afastamentos', 'saude-psicossocial', 'atestados', 'estoque-epi', 'consumo-epi', 'epi-compras'
        ],
        'Controladoria': [
            'financeiro', 'control-horas-autorizacao'
        ],
        'ISO 9001': [
            'iso-temperatura-injetoras', 'iso-organograma', 'gerenciar-avaliacoes', 
            'iso-swot', 'iso-avaliacao-colaboradores'
        ],
        'Manutenção': [
            'iso-manutencao', 'iso-maquinas', 'iso-mecanicos', 'cadastro-mecanicos', 
            'mecanico-mobile', 'manutencao-mecanico', 'chamados-manutencao'
        ],
        'Logística': [
            'frota-veiculos', 'frota-motoristas', 'frota-utilizacao', 'frota-destinos', 'frota-tabelas-frete'
        ],
        'Jurídico': [
            'juridico-processos', 'juridico-clientes', 'juridico-automacao', 'juridico-financeiro',
            'juridico-documentos', 'compliance-denuncia', 'juridico-analise-cpf'
        ],
        'Geral / Admin': [
            'agenda', 'empresas', 'relatorios', 'admin-usuarios', 'admin-config-iso'
        ]
    };

    // Identificar seções que não estão nos grupos definidos (para garantir que nada fique de fora)
    const secoesAgrupadas = new Set(Object.values(gruposPermissoes).flat());
    const secoesRestantes = (typeof TODAS_SECOES !== 'undefined' ? TODAS_SECOES : []).filter(s => !secoesAgrupadas.has(s));
    
    if (secoesRestantes.length > 0) {
        gruposPermissoes['Outros'] = secoesRestantes;
    }

    for (const [grupo, secoes] of Object.entries(gruposPermissoes)) {
        const secoesValidas = (typeof TODAS_SECOES !== 'undefined') ? secoes.filter(s => TODAS_SECOES.includes(s)) : secoes;
        
        if (secoesValidas.length === 0) continue;

        secoesContainer.innerHTML += `<div class="col-12 mt-3 mb-2"><h6 class="border-bottom pb-1 text-primary fw-bold">${grupo}</h6></div>`;

        secoesValidas.forEach(secao => {
            const isChecked = (permissoes.secoesPermitidas || []).includes(secao);
            const label = secao.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
            secoesContainer.innerHTML += `
                <div class="col-md-4 mb-1">
                    <div class="form-check">
                        <input class="form-check-input" type="checkbox" value="${secao}" id="perm-check-${secao}" ${isChecked ? 'checked' : ''}>
                        <label class="form-check-label small" for="perm-check-${secao}">${label}</label>
                    </div>
                </div>
            `;
        });
    }

    // Popular setores
    const setorSelect = document.getElementById('perm-user-setor');
    setorSelect.innerHTML = '<option value="">Todos os setores</option>';
    
    try {
        const setoresSnap = await db.collection('setores').orderBy('descricao').get();
        const todosSetores = new Set();
        setoresSnap.forEach(doc => {
            if (doc.data().descricao) todosSetores.add(doc.data().descricao);
        });
        Array.from(todosSetores).sort().forEach(setor => {
            setorSelect.innerHTML += `<option value="${setor}">${setor}</option>`;
        });
    } catch (e) { console.error("Erro ao carregar setores:", e); }

    setorSelect.value = permissoes.restricaoSetor || '';

    // Popular funcionários para vínculo
    const funcSelect = document.getElementById('perm-user-funcionario');
    if (funcSelect) {
        funcSelect.innerHTML = '<option value="">Carregando...</option>';
        try {
            const snap = await db.collection('funcionarios').get();
            funcSelect.innerHTML = '<option value="">Sem vínculo</option>';
            
            let funcionariosAtivos = [];
            snap.forEach(doc => {
                const func = doc.data();
                if (func.status === 'Ativo') {
                    funcionariosAtivos.push({ id: doc.id, nome: func.nome });
                }
            });
            
            // Ordenar por nome
            funcionariosAtivos.sort((a, b) => a.nome.localeCompare(b.nome));
            
            funcionariosAtivos.forEach(func => {
                const selected = (userData.funcionarioId === func.id) ? 'selected' : '';
                funcSelect.innerHTML += `<option value="${func.id}" ${selected}>${func.nome}</option>`;
            });
        } catch (e) {
            console.error("Erro ao carregar funcionários:", e);
            funcSelect.innerHTML = '<option value="">Erro ao carregar</option>';
        }
    }

    const modal = new bootstrap.Modal(document.getElementById('permissoesModal'));
    modal.show();
}

async function salvarPermissoes() {
    const uid = document.getElementById('perm-user-uid').value;
    const nome = document.getElementById('perm-user-nome').value;
    const isAdmin = document.getElementById('perm-is-admin').checked;
    const permIsMecanicoEl = document.getElementById('perm-is-mecanico');
    const isMecanico = permIsMecanicoEl ? permIsMecanicoEl.checked : false;
    const isMecanicoAdminEl = document.getElementById('perm-is-mecanico-admin');
    const isMecanicoAdmin = isMecanicoAdminEl ? isMecanicoAdminEl.checked : false;
    const permPermitirEscavadorEl = document.getElementById('perm-permitir-escavador');
    const permitirEscavador = permPermitirEscavadorEl ? permPermitirEscavadorEl.checked : false;
    const hasIsoAccessEl = document.getElementById('perm-has-iso-access');
    const hasIsoAccess = hasIsoAccessEl ? hasIsoAccessEl.checked : false;
    const restricaoSetor = document.getElementById('perm-user-setor').value;
    const funcionarioId = document.getElementById('perm-user-funcionario')?.value || null;

    const permAcessoAIEl = document.getElementById('perm-acesso-ai');
    const acessoAI = permAcessoAIEl ? permAcessoAIEl.checked : false;

    const secoesPermitidas = [];
    document.querySelectorAll('#perm-secoes-container input[type="checkbox"]:checked').forEach(checkbox => {
        secoesPermitidas.push(checkbox.value);
    });

    try {
        await db.collection('usuarios').doc(uid).set({
            nome: nome,
            email: document.getElementById('perm-user-email').textContent, // Manter o email
            funcionarioId: funcionarioId,
            permissoes: {
                isAdmin: isAdmin,
                isMecanico: isMecanico,
                isMecanicoAdmin: isMecanicoAdmin,
                permitirEscavador: permitirEscavador,
                acessoAI: acessoAI,
                hasIsoAccess: hasIsoAccess,
                secoesPermitidas: secoesPermitidas,
                restricaoSetor: restricaoSetor || null
            }
        }, { merge: true });

        mostrarMensagem('Permissões salvas com sucesso!', 'success');
        const modalInst = bootstrap.Modal.getOrCreateInstance(document.getElementById('permissoesModal'));
        if (modalInst) modalInst.hide();
        await carregarUsuariosAdmin();
    } catch (error) {
        console.error("Erro ao salvar permissões:", error);
        mostrarMensagem('Erro ao salvar permissões.', 'error');
    }
}

async function abrirModalNovoUsuario() {
    const modalEl = document.getElementById('novoUsuarioModal');
    if (!modalEl) {
        console.error("Modal de novo usuário não encontrado no HTML.");
        return;
    }

    document.getElementById('form-novo-usuario').reset();
    
    const select = document.getElementById('novo-usuario-funcionario');
    if (select) {
        select.innerHTML = '<option value="">Carregando...</option>';
        try {
            const snap = await db.collection('funcionarios').where('status', '==', 'Ativo').orderBy('nome').get();
            select.innerHTML = '<option value="">Selecione um funcionário</option>';
            snap.forEach(doc => {
                select.innerHTML += `<option value="${doc.id}">${doc.data().nome}</option>`;
            });
        } catch (e) {
            console.error("Erro ao carregar funcionários:", e);
            select.innerHTML = '<option value="">Erro ao carregar</option>';
        }
    }

    const modal = new bootstrap.Modal(modalEl);
    modal.show();
}

async function salvarNovoUsuario() {
    const email = document.getElementById('novo-usuario-email').value;
    const senha = document.getElementById('novo-usuario-senha').value;
    const select = document.getElementById('novo-usuario-funcionario');
    const funcionarioId = select.value;
    const nome = select.options[select.selectedIndex]?.text;

    if (!email || !senha || !funcionarioId) {
        mostrarMensagem("Preencha todos os campos.", "warning");
        return;
    }

    if (senha.length < 6) {
        mostrarMensagem("A senha deve ter no mínimo 6 caracteres.", "warning");
        return;
    }

    try {
        const apiKey = window.__FIREBASE_CONFIG__?.apiKey || firebase.app().options.apiKey;
        // Cria o usuário via Identity Toolkit REST API para NÃO deslogar o Administrador atual
        const signUpRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: email.trim(),
                    password: senha,
                    returnSecureToken: true
                })
            }
        );

        const signUpData = await signUpRes.json();
        if (!signUpRes.ok) {
            const errCode = signUpData?.error?.message || '';
            if (errCode.includes('EMAIL_EXISTS')) {
                throw { code: 'auth/email-already-in-use', message: 'Este e-mail já está cadastrado.' };
            }
            throw new Error(errCode || 'Falha ao criar conta no Firebase Authentication.');
        }

        const novoUid = signUpData.localId;

        // Cria o documento do usuário no Firestore com permissões padrão e credencial sincronizada
        await db.collection('usuarios').doc(novoUid).set({
            email: email.trim(),
            nome: nome,
            funcionarioId: funcionarioId,
            senhaGerenciada: senha,
            permissoes: {
                isAdmin: false,
                isMecanico: false,
                isMecanicoAdmin: false,
                secoesPermitidas: ['dashboard'], // Acesso inicial apenas ao dashboard
                restricaoSetor: null
            }
        });

        mostrarMensagem("Usuário criado com sucesso! Edite as permissões conforme necessário.", "success");

        const modalEl = document.getElementById('novoUsuarioModal');
        if (modalEl) {
            const modalInst = bootstrap.Modal.getOrCreateInstance(modalEl);
            if (modalInst) modalInst.hide();
        }
        await carregarUsuariosAdmin(); // Atualiza a lista de usuários

    } catch (error) {
        console.error("Erro ao criar novo usuário:", error);
        if (error.code === 'auth/email-already-in-use') {
            mostrarMensagem("Este e-mail já está cadastrado no sistema.", "error");
        } else {
            mostrarMensagem(`Erro ao criar usuário: ${error.message}`, "error");
        }
    }
}

/**
 * Alterna a exibição de um campo de senha entre 'password' e 'text'.
 */
function alternarVisibilidadeInputSenha(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const icon = btnEl ? btnEl.querySelector('i') : null;
    if (input.type === 'password') {
        input.type = 'text';
        if (icon) icon.className = 'fas fa-eye-slash';
    } else {
        input.type = 'password';
        if (icon) icon.className = 'fas fa-eye';
    }
}

/**
 * Abre o modal de alteração de senha a partir do modal de Permissões.
 */
async function abrirModalAlterarSenhaPeloModalPermissoes() {
    const uid = document.getElementById('perm-user-uid')?.value;
    if (!uid) return;
    const permModalEl = document.getElementById('permissoesModal');
    if (permModalEl) {
        const permInst = bootstrap.Modal.getInstance(permModalEl);
        if (permInst) permInst.hide();
    }
    await abrirModalAlterarSenhaUsuario(uid);
}

/**
 * Abre o modal para que o Administrador Total (permissoes.isAdmin === true)
 * altere diretamente a senha de um usuário.
 */
async function abrirModalAlterarSenhaUsuario(uid) {
    if (!window.currentUserPermissions?.isAdmin) {
        mostrarMensagem('Acesso restrito: apenas o Administrador Total do sistema pode alterar senhas de usuários.', 'error');
        return;
    }

    try {
        const userDoc = await db.collection('usuarios').doc(uid).get();
        if (!userDoc.exists) {
            mostrarMensagem('Usuário não encontrado.', 'error');
            return;
        }

        const userData = userDoc.data();
        const modalEl = document.getElementById('alterarSenhaUsuarioModal');
        if (!modalEl) {
            mostrarMensagem('Modal de alteração de senha não encontrado na página.', 'error');
            return;
        }

        document.getElementById('alt-senha-uid').value = uid;
        document.getElementById('alt-senha-email').value = userData.email || '';
        document.getElementById('alt-senha-nome-display').textContent = userData.nome || 'Usuário';
        document.getElementById('alt-senha-email-display').textContent = userData.email || '';

        const novaInput = document.getElementById('alt-senha-nova');
        const confInput = document.getElementById('alt-senha-confirmar');
        const atualInput = document.getElementById('alt-senha-atual-opcional');
        if (novaInput) { novaInput.value = ''; novaInput.type = 'password'; }
        if (confInput) { confInput.value = ''; confInput.type = 'password'; }
        if (atualInput) { atualInput.value = ''; }

        const currentUser = firebase.auth().currentUser;
        const isSelf = currentUser && currentUser.uid === uid;
        const hasManagedPass = Boolean(userData.senhaGerenciada);
        const badgeEl = document.getElementById('alt-senha-sync-badge');
        const atualWrapper = document.getElementById('alt-senha-atual-wrapper');

        if (badgeEl) {
            if (isSelf) {
                badgeEl.innerHTML = '<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle me-1"></i>Sua própria conta (Alteração direta ativa)</span>';
            } else if (hasManagedPass) {
                badgeEl.innerHTML = '<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle me-1"></i>Conta sincronizada (Alteração direta ativa)</span>';
            } else {
                badgeEl.innerHTML = '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle"><i class="fas fa-info-circle me-1"></i>Conta anterior à sincronização automática</span>';
            }
        }

        if (atualWrapper) {
            if (!isSelf && !hasManagedPass) {
                atualWrapper.classList.remove('d-none');
            } else {
                atualWrapper.classList.add('d-none');
            }
        }

        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();
    } catch (error) {
        console.error('Erro ao abrir modal de alteração de senha:', error);
        mostrarMensagem('Erro ao carregar dados do usuário.', 'error');
    }
}

/**
 * Envia o link de redefinição de senha por e-mail a partir do modal de Alterar Senha.
 */
async function enviarEmailResetPeloModalSenha() {
    const email = document.getElementById('alt-senha-email')?.value;
    if (!email) return;
    await resetarSenhaUsuario(email);
}

/**
 * Salva a nova senha definida pelo Administrador Total para o usuário selecionado.
 */
async function salvarNovaSenhaUsuarioAdmin() {
    if (!window.currentUserPermissions?.isAdmin) {
        mostrarMensagem('Acesso negado: apenas o Administrador Total do sistema pode alterar senhas.', 'error');
        return;
    }

    const uid = document.getElementById('alt-senha-uid')?.value;
    const email = document.getElementById('alt-senha-email')?.value?.trim();
    const novaSenha = document.getElementById('alt-senha-nova')?.value || '';
    const confirmarSenha = document.getElementById('alt-senha-confirmar')?.value || '';
    const senhaAtualInformada = document.getElementById('alt-senha-atual-opcional')?.value || '';

    if (!uid || !email) {
        mostrarMensagem('Usuário inválido.', 'error');
        return;
    }

    if (!novaSenha || novaSenha.length < 6) {
        mostrarMensagem('A nova senha deve ter no mínimo 6 caracteres.', 'warning');
        return;
    }

    if (novaSenha !== confirmarSenha) {
        mostrarMensagem('A confirmação de senha não confere com a nova senha digitada.', 'warning');
        return;
    }

    const btnSalvar = document.getElementById('btn-salvar-nova-senha-admin');
    const htmlOriginal = btnSalvar ? btnSalvar.innerHTML : '';
    if (btnSalvar) {
        btnSalvar.disabled = true;
        btnSalvar.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Alterando...';
    }

    try {
        const currentUser = firebase.auth().currentUser;
        const userDoc = await db.collection('usuarios').doc(uid).get();
        const userData = userDoc.exists ? userDoc.data() : {};
        const senhaAnteriorConhecida = senhaAtualInformada || userData.senhaGerenciada || '';
        const apiKey = window.__FIREBASE_CONFIG__?.apiKey || firebase.app().options.apiKey;

        let alteradoDiretoNoAuth = false;

        // 1. Se o Administrador estiver alterando a sua própria senha
        if (currentUser && currentUser.uid === uid) {
            try {
                await currentUser.updatePassword(novaSenha);
                alteradoDiretoNoAuth = true;
            } catch (selfErr) {
                if (selfErr.code === 'auth/requires-recent-login' && senhaAnteriorConhecida) {
                    const cred = firebase.auth.EmailAuthProvider.credential(email, senhaAnteriorConhecida);
                    await currentUser.reauthenticateWithCredential(cred);
                    await currentUser.updatePassword(novaSenha);
                    alteradoDiretoNoAuth = true;
                }
            }
        }

        // 2. Tenta via Endpoint Backend (/api/admin-users) com Firebase Admin SDK ou Identity Toolkit
        if (!alteradoDiretoNoAuth && currentUser) {
            try {
                const idToken = await currentUser.getIdToken();
                const apiRes = await fetch('/api/admin-users', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${idToken}`
                    },
                    body: JSON.stringify({
                        action: 'changeUserPassword',
                        targetUid: uid,
                        targetEmail: email,
                        newPassword: novaSenha,
                        currentPassword: senhaAnteriorConhecida
                    })
                });

                if (apiRes.ok) {
                    const apiData = await apiRes.json();
                    if (apiData.success) {
                        alteradoDiretoNoAuth = true;
                    }
                }
            } catch (apiErr) {
                console.warn('Endpoint /api/admin-users indisponível localmente, usando sincronização direta:', apiErr.message);
            }
        }

        // 3. Se ainda não alterou no Auth e temos a senha anterior/gerenciada, atualiza direto via Identity Toolkit REST API
        // (Não desloga o Administrador atual!)
        if (!alteradoDiretoNoAuth && senhaAnteriorConhecida) {
            const signInRes = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: email,
                        password: senhaAnteriorConhecida,
                        returnSecureToken: true
                    })
                }
            );

            if (signInRes.ok) {
                const signInData = await signInRes.json();
                const updateRes = await fetch(
                    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${apiKey}`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            idToken: signInData.idToken,
                            password: novaSenha,
                            returnSecureToken: true
                        })
                    }
                );

                if (updateRes.ok) {
                    alteradoDiretoNoAuth = true;
                }
            } else if (senhaAtualInformada) {
                throw new Error('A "Senha Atual do Usuário" informada está incorreta.');
            }
        }

        // 4. Registra a nova senha gerenciada no documento do usuário no Firestore
        await db.collection('usuarios').doc(uid).set({
            senhaGerenciada: novaSenha,
            senhaAlteradaPorAdminEm: firebase.firestore.FieldValue.serverTimestamp(),
            senhaAlteradaPorAdminUid: currentUser ? currentUser.uid : null
        }, { merge: true });

        const modalEl = document.getElementById('alterarSenhaUsuarioModal');
        if (modalEl) {
            const modalInst = bootstrap.Modal.getInstance(modalEl);
            if (modalInst) modalInst.hide();
        }

        await carregarUsuariosAdmin();

        if (alteradoDiretoNoAuth) {
            mostrarMensagem(`Senha do usuário ${email} alterada com sucesso!`, 'success');
        } else {
            mostrarMensagem(
                `Nova senha registrada para ${email}! Caso a conta seja antiga e o usuário esteja deslogado, informe a senha anterior no campo opcional ou envie o link por e-mail.`,
                'info'
            );
        }
    } catch (error) {
        console.error('Erro ao alterar senha do usuário:', error);
        mostrarMensagem(`Erro ao alterar senha: ${error.message}`, 'error');
    } finally {
        if (btnSalvar) {
            btnSalvar.disabled = false;
            btnSalvar.innerHTML = htmlOriginal;
        }
    }
}

async function exibirSenhaCadastrada() {
    if (!window.currentUserPermissions?.isAdmin) {
        mostrarMensagem('Apenas o Administrador Total pode consultar ou gerenciar senhas.', 'error');
        return;
    }

    const comSenha = todosUsuariosAdmin.filter(u => Boolean(u.senhaGerenciada));
    if (comSenha.length === 0) {
        mostrarMensagem(
            'Nenhuma senha sincronizada ainda. Ao alterar a senha pelo botão de cadeado (Alterar Senha) ou após o login dos usuários, elas ficarão disponíveis aqui.',
            'info'
        );
        return;
    }

    const linhas = comSenha
        .map(u => `• ${u.nome || 'Usuário'} (${u.email}): ${u.senhaGerenciada}`)
        .join('\n');

    alert(`SENHAS SINCRONIZADAS (VISÍVEL APENAS AO ADMIN MASTER):\n\n${linhas}`);
}

async function resetarSenhaUsuario(email) {

    if (!confirm(`Deseja enviar um e-mail de redefinição de senha para ${email}?`)) {
        return;
    }

    try {
        await firebase.auth().sendPasswordResetEmail(email);
        mostrarMensagem(`E-mail de redefinição de senha enviado para ${email}.`, "success");
    } catch (error) {
        console.error("Erro ao enviar e-mail de reset de senha:", error);
        mostrarMensagem(`Erro ao enviar e-mail: ${error.message}`, "error");
    }
}

async function excluirUsuario(uid, email) {
    const currentUser = firebase.auth().currentUser;
    if (currentUser && currentUser.uid === uid) {
        mostrarMensagem("Você não pode excluir o seu próprio usuário logado.", "warning");
        return;
    }

    if (!confirm(`ATENÇÃO!\n\nTem certeza que deseja excluir o usuário ${email}?\n\nEsta ação removerá todos os acessos e permissões do usuário do sistema.`)) {
        return;
    }

    try {
        // No lado do cliente, não podemos excluir o usuário da Autenticação do Firebase.
        // A melhor abordagem é remover o registro do usuário do Firestore,
        // o que efetivamente remove todas as suas permissões e o acesso ao sistema.
        await db.collection('usuarios').doc(uid).delete();

        mostrarMensagem("Usuário removido do sistema com sucesso!", "success");
        await carregarUsuariosAdmin(); // Atualiza a lista

    } catch (error) {
        console.error("Erro ao excluir usuário:", error);
        if (error.code === 'permission-denied' || error.message?.toLowerCase().includes('permissions')) {
            mostrarMensagem(
                "Permissão insuficiente no Firestore para excluir o usuário.\n\n" +
                "Certifique-se de que sua conta possui 'permissoes.isAdmin: true' e que a regra atualizada de exclusão para a coleção 'usuarios' foi publicada no Firebase Console.",
                "error"
            );
        } else {
            mostrarMensagem(`Erro ao excluir usuário: ${error.message}`, "error");
        }
    }
}