// api/admin-users.js
// Endpoint Serverless para Administração de Contas (Alteração de Senha pelo Administrador Total)

import fs from 'fs';
import path from 'path';

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'sys-rh-d5f0d';
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyCLr3ogjIwFQP43lhhgr_zCoO3d1XOc9ag';

/**
 * Valida o Firebase ID Token do solicitante via Identity Toolkit REST API.
 */
async function verifyFirebaseIdToken(idToken) {
    if (!idToken) throw new Error('Token de autenticação ausente.');

    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken })
        }
    );

    if (!res.ok) {
        throw new Error('Token Firebase inválido ou expirado.');
    }

    const data = await res.json();
    const user = data.users && data.users[0];
    if (!user || !user.localId) {
        throw new Error('Usuário solicitante não encontrado no Firebase Authentication.');
    }

    return {
        uid: user.localId,
        email: user.email || '',
        disabled: !!user.disabled
    };
}

/**
 * Busca um documento no Firestore usando o token do solicitante.
 */
async function getFirestoreDoc(collection, docId, idToken) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${collection}/${docId}`;
    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` }
    });
    if (!res.ok) return null;
    return await res.json();
}

/**
 * Confirma que o usuário logado possui permissoes.isAdmin == true no Firestore.
 */
async function assertTotalAdmin(idToken) {
    const caller = await verifyFirebaseIdToken(idToken);
    if (caller.disabled) {
        throw new Error('Conta administrativa desativada.');
    }

    const userDoc = await getFirestoreDoc('usuarios', caller.uid, idToken);
    const isAdmin = userDoc?.fields?.permissoes?.mapValue?.fields?.isAdmin?.booleanValue === true;

    if (!isAdmin) {
        throw new Error('Acesso negado: apenas o Administrador Total do sistema pode alterar senhas de usuários.');
    }

    return caller;
}

/**
 * Tenta inicializar o Firebase Admin SDK se houver credencial de serviço configurada
 * (via variável de ambiente FIREBASE_SERVICE_ACCOUNT_KEY ou arquivo serviceAccountKey.json).
 */
async function getFirebaseAdminAuth() {
    try {
        const adminModule = await import('firebase-admin');
        const admin = adminModule.default || adminModule;

        if (!admin.apps || admin.apps.length === 0) {
            let credentialObj = null;

            if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
                credentialObj = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
            } else {
                const keyPath = path.resolve(process.cwd(), 'serviceAccountKey.json');
                if (fs.existsSync(keyPath)) {
                    credentialObj = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
                }
            }

            if (!credentialObj) {
                return null;
            }

            admin.initializeApp({
                credential: admin.credential.cert(credentialObj)
            });
        }

        return admin.auth();
    } catch (err) {
        return null;
    }
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    try {
        const authHeader = req.headers.authorization || '';
        const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : (req.body?.idToken || '');
        const { action, targetUid, targetEmail, newPassword, currentPassword } = req.body || {};

        // 1. Verifica obrigatoriamente se quem chamou é Administrador Total (isAdmin === true)
        const adminCaller = await assertTotalAdmin(idToken);

        if (action !== 'changeUserPassword') {
            return res.status(400).json({ error: 'Ação inválida.' });
        }

        if (!newPassword || String(newPassword).length < 6) {
            return res.status(400).json({ error: 'A nova senha deve ter no mínimo 6 caracteres.' });
        }

        // 2. Tenta atualizar via Firebase Admin SDK (se houver Service Account configurada no servidor)
        const adminAuth = await getFirebaseAdminAuth();
        if (adminAuth && targetUid) {
            await adminAuth.updateUser(targetUid, { password: String(newPassword) });
            return res.status(200).json({
                success: true,
                method: 'firebase_admin_sdk',
                updatedBy: adminCaller.uid
            });
        }

        // 3. Se não houver Service Account, mas a senha anterior/gerenciada estiver disponível,
        // atualiza diretamente no Firebase Auth via Identity Toolkit REST API
        if (targetEmail && currentPassword) {
            const signInRes = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: targetEmail,
                        password: currentPassword,
                        returnSecureToken: true
                    })
                }
            );

            if (signInRes.ok) {
                const signInData = await signInRes.json();
                const updateRes = await fetch(
                    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${FIREBASE_API_KEY}`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            idToken: signInData.idToken,
                            password: String(newPassword),
                            returnSecureToken: true
                        })
                    }
                );

                if (updateRes.ok) {
                    return res.status(200).json({
                        success: true,
                        method: 'identity_toolkit_rest',
                        updatedBy: adminCaller.uid
                    });
                }
            }
        }

        return res.status(200).json({
            success: false,
            requiresClientSync: true,
            message: 'Service Account não configurada no servidor; prosseguindo com sincronização direta.'
        });
    } catch (error) {
        console.error('[ADMIN-USERS API]', error.message);
        return res.status(403).json({
            success: false,
            error: error.message || 'Não foi possível processar a alteração de senha.'
        });
    }
}

