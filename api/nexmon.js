// api/nexmon.js
// Endpoint Serverless / Backend de Validação Administrativa e Provisionamento de Credenciais NEXMON v1.0

import crypto from 'crypto';

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'sys-rh-d5f0d';
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyCLr3ogjIwFQP43lhhgr_zCoO3d1XOc9ag';

/**
 * Valida o Firebase ID Token via Identity Toolkit REST API e retorna o UID do usuário autenticado.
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
        throw new Error('Usuário não encontrado no Firebase Authentication.');
    }

    return {
        uid: user.localId,
        email: user.email || '',
        disabled: !!user.disabled
    };
}

/**
 * Consulta um documento no Firestore usando o token do próprio solicitante (respeitando Security Rules).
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
 * Valida no servidor se o UID autenticado é o Administrador Autorizado do NEXMON.
 */
async function validateAdminAccess(idToken) {
    const authUser = await verifyFirebaseIdToken(idToken);
    if (authUser.disabled) {
        throw new Error('Conta desativada.');
    }

    const userDoc = await getFirestoreDoc('usuarios', authUser.uid, idToken);
    const isAdmin = userDoc?.fields?.permissoes?.mapValue?.fields?.isAdmin?.booleanValue === true;

    if (!isAdmin) {
        throw new Error('Acesso negado: privilégios administrativos exigidos para o NEXMON.');
    }

    const settingsDoc = await getFirestoreDoc('nexmon_settings', 'general', idToken);
    const authorizedUidsValues = settingsDoc?.fields?.authorizedAdminUids?.arrayValue?.values || [];
    const authorizedUids = authorizedUidsValues.map(v => v.stringValue).filter(Boolean);

    if (authorizedUids.length > 0 && !authorizedUids.includes(authUser.uid)) {
        throw new Error('Acesso negado: seu UID não consta na lista de administradores autorizados do NEXMON.');
    }

    return authUser;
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
        const { action, payload } = req.body || {};

        if (action === 'validateAdmin') {
            const adminUser = await validateAdminAccess(idToken);
            return res.status(200).json({
                authorized: true,
                uid: adminUser.uid,
                email: adminUser.email,
                timestamp: new Date().toISOString()
            });
        }

        if (action === 'issueDeviceCredential') {
            const adminUser = await validateAdminAccess(idToken);
            const deviceId = (payload?.deviceId || '').trim();
            if (!deviceId) {
                return res.status(400).json({ error: 'deviceId é obrigatório.' });
            }

            // Cria uma identidade exclusiva no Firebase Auth para o dispositivo (sem privilégios de admin)
            const deviceSecret = crypto.randomBytes(24).toString('base64url');
            const deviceEmail = `agent.${deviceId.toLowerCase().replace(/[^a-z0-9]/g, '')}.${Date.now()}@nexmon-device.internal`;

            const signUpRes = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`,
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
                const errText = await signUpRes.text();
                return res.status(500).json({ error: 'Falha ao provisionar identidade do dispositivo: ' + errText });
            }

            const signUpData = await signUpRes.json();
            const enrollmentTokenHash = crypto.createHash('sha256').update(deviceSecret).digest('hex');

            // Token de instalação compacto (base64url) contendo apenas credencial individual do dispositivo
            const enrollmentBundle = Buffer.from(JSON.stringify({
                v: '1.0',
                projectId: FIREBASE_PROJECT_ID,
                apiKey: FIREBASE_API_KEY,
                deviceId,
                agentAuthUid: signUpData.localId,
                deviceEmail,
                deviceSecret,
                enrollmentTokenHash
            }), 'utf8').toString('base64url');

            return res.status(200).json({
                success: true,
                issuedBy: adminUser.uid,
                deviceId,
                agentAuthUid: signUpData.localId,
                enrollmentTokenHash,
                enrollmentKey: `NXM1-${enrollmentBundle}`
            });
        }

        return res.status(400).json({ error: 'Ação inválida.' });
    } catch (error) {
        console.error('[NEXMON API]', error.message);
        return res.status(403).json({
            authorized: false,
            error: error.message || 'Erro de autorização no NEXMON.'
        });
    }
}

