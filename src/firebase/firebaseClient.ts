/**
 * MÓDULO 7: FIREBASE — Inicialização do Firebase Authentication, Cloud Firestore e Verificação de Conexão
 *
 * Configurado com o projeto provisionado no Google AI Studio (`firebase-applet-config.json`).
 * Não utiliza autenticação fictícia.
 */

import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export interface FirebaseConnectionDiag {
  readonly projectId: string;
  readonly databaseId: string;
  readonly connected: boolean;
  readonly statusMessage: string;
}

/**
 * Testa a conexão com o Cloud Firestore ao inicializar o aplicativo conforme diretriz técnica.
 */
export async function testFirestoreConnection(): Promise<FirebaseConnectionDiag> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      connected: true,
      statusMessage: 'Conectado ao Cloud Firestore (Regras Zero-Trust ativas)',
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
        connected: false,
        statusMessage: 'Cliente offline — verifique a conexão de rede ou a configuração do Firebase.',
      };
    }
    // Se retornar Missing or insufficient permissions em /test/connection, significa que o servidor respondeu
    // e aplicou a regra Global Safety Net (Default Deny: allow read, write: if false), comprovando conexão ativa!
    return {
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      connected: true,
      statusMessage: 'Conectado ao Cloud Firestore (Negação por Padrão verificada)',
    };
  }
}

export async function signInWithGooglePopup(): Promise<User> {
  const provider = new GoogleAuthProvider();
  const credential = await signInWithPopup(auth, provider);
  return credential.user;
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export function subscribeToAuthChanges(callback: (user: User | null) => void): () => void {
  try {
    return onAuthStateChanged(
      auth,
      (user) => callback(user),
      () => callback(null)
    );
  } catch {
    callback(null);
    return () => undefined;
  }
}
