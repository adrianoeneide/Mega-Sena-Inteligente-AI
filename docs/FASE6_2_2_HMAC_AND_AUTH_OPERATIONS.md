# MEGA SENA INTELIGENTE AI — Operação de Autenticação Firebase, Segredos HMAC, Domínios HKDF, Migração Controlada e Sessão End-to-End (Fases 6.2.2, 6.2.2.4 e 6.2.3)

Identificadores:
- `MEGASENA_FASE_6_2_2_SECURITY_HARDENING_V1`
- `MEGASENA_FASE_6_2_2_4_SECURITY_FINDINGS_REMEDIATION_V1`
- `MEGASENA_FASE_6_2_3_FRONTEND_SESSION_AND_AUTHENTICATED_PERSISTENCE_V1`

## 1. Provisionamento do Segredo HMAC (SEC-02)

1. Gere um segredo criptográfico forte de no mínimo 256 bits fora do código-fonte:
   ```bash
   openssl rand -base64 32
   ```
2. Configure o valor exclusivamente no gerenciador de segredos do ambiente (Secret Manager / AI Studio Secrets) na variável:
   - `COMBINATORIAL_AUTH_HMAC_SECRET`
3. Critérios aplicados automaticamente pelo `ServerHmacKeyManager` na inicialização (`fail-closed`):
   - Comprimento mínimo: `32` caracteres.
   - Sem espaços ou quebras de linha.
   - Diversidade mínima (`>= 10` caracteres distintos) e entropia de Shannon mínima (`>= 3.0` bits/caractere).
   - Rejeição automática de padrões sequenciais, repetições ou strings legadas/demonstração (`msia-phase5-1-server-only`, `msia-phase6-server-only`, `changeme`, etc.).
   - Caso ausente, vazio ou fraco, `createLotteryExpressApp()`, `CombinatorialAuthGuard`, `AiAuditRepository`, `FirestoreAiAuditRepository` e `AiPersistenceMigrationService` recusam inicialização imediatamente.

## 2. Separação Criptográfica de Domínios via HKDF-SHA256 (AUD-03)

O segredo mestre `COMBINATORIAL_AUTH_HMAC_SECRET` **não** é usado diretamente nas operações HMAC. O `ServerHmacKeyManager` deriva subchaves independentes de 256 bits usando `crypto.hkdfSync('sha256', masterSecret, salt, info, 32)` com salt versionado `megasena-inteligente-ai:hkdf-sha256:v1`:

| Domínio (`HmacKeyDomain`) | Contexto HKDF (`info`) | Uso Exclusivo |
| :--- | :--- | :--- |
| `SESSION_TOKEN` | `msia:hmac:v1:domain:session-token` | Tokens internos `msia_tok` (`CombinatorialAuthGuard`) |
| `AI_AUDIT_AND_CHAT` | `msia:hmac:v1:domain:ai-audit-and-chat` | Registros de auditoria e threads de chat IA (local e Firestore) |
| `MIGRATION_PRODUCTION_APPROVAL` | `msia:hmac:v1:domain:migration-production-approval` | Aprovações single-use (`approvalId` + `nonce`) e diário de consumo |
| `MIGRATION_EXECUTION_STATE` | `msia:hmac:v1:domain:migration-execution-state` | Diário de estado de execução e checkpoints de rotação/migração |

### Estratégia de Migração de Artefatos Pré-HKDF e Recuperação

1. **Ativação Controlada da Janela de Transição:** durante janela explícita de migração de artefatos antigos assinados pré-HKDF, habilite `allowLegacyMasterKeyTransition: true` (ou `COMBINATORIAL_AUTH_HMAC_ALLOW_LEGACY_TRANSITION=true` somente pelo período controlado da migração).
2. **Assinatura Sempre na Subchave Ativa:** qualquer nova escrita, rotação ou reassinatura emite HMAC-SHA256 exclusivamente com a subchave derivada HKDF-SHA256 do domínio alvo.
3. **Upgrade Local:** execute `AiAuditRepository.rotateStoreHmacSignatures({ acceptLegacyPreHkdfArtifacts: true })` para verificar artefatos legados/anteriores e regravá-los atomicamente com a subchave HKDF ativa do domínio `AI_AUDIT_AND_CHAT`.
4. **Encerramento da Transição:** após migrar todos os artefatos locais e do Firestore (e expirarem sessões `msia_tok` antigas com TTL `<= 24h`), desative `allowLegacyMasterKeyTransition` (padrão `false`) para que assinaturas pré-HKDF deixem de ser aceitas.

## 3. Rotação Controlada em Lotes no Firestore, Rollback e Gate de Aposentadoria (AUD-06)

Para rotacionar `COMBINATORIAL_AUTH_HMAC_SECRET` em persistência Firestore sem invalidar documentos válidos:

1. **Dual-Verification (Etapa 1):**
   - Mova o segredo anterior `S_antigo` para `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS` (suporta múltiplos valores separados por vírgula).
   - Defina `COMBINATORIAL_AUTH_HMAC_SECRET=S_novo`.
2. **Inspeção Obrigatória em `dryRun: true` (Etapa 2):**
   - `FirestoreHmacRotationService.rotateCollectionHmacSignatures(...)` executa com `dryRun: true` por padrão:
     - Pagina `aiAuditRecords` e `aiConversations` em ordem determinística por `__name__` ASC (`listCollectionPage`).
     - Classifica documentos entre subchave ativa, chaves anteriores (`COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS`), pré-HKDF e adulterados.
     - Mantém `safeToRetirePreviousKeys: false` enquanto houver qualquer documento pendente ou quando em `dryRun`.
3. **Reassinatura Auditável em Lotes com Concorrência Otimista e Checkpoint (Etapa 3):**
   - Bloqueia execução direta contra Firestore de produção sem autorização específica e bloqueio de ambiente ativo nesta fase (`ROTATION_PRODUCTION_BLOCKED`).
   - Em ambientes autorizados (`EMULATOR` / `NON_PROD_DEV`), cria backup local de rollback JSON + SHA-256 antes da primeira escrita, grava diário assinado (`MIGRATION_EXECUTION_STATE`) após cada lote/documento para suportar retomada idempotente (`allowResumeAfterPartialFailure: true`), usa condição de concorrência otimista (`currentDocument.updateTime`) com retentativas e pula documentos já assinados pela subchave ativa.
4. **Reconciliação e Gate de Aposentadoria (Etapa 4):**
   - Ao final, revalida todas as coleções usando **exclusivamente** a subchave HKDF ativa (`previousSecrets: []`, `allowLegacyMasterKeyTransition: false`).
   - Somente quando `remainingPreviousKeyDocumentsCount === 0` e `tamperedDocumentsCount === 0`, o relatório retorna `safeToRetirePreviousKeys: true`.
   - **Regra obrigatória:** nunca remova uma chave de `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS` enquanto `safeToRetirePreviousKeys` for `false` ou houver sessões `msia_tok` ativas dentro do TTL máximo de 24h.
5. **Plano de Rollback:**
   - Em caso de erro operacional após rotação parcial, mantenha `S_antigo` em `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS` (garantindo leitura contínua tanto dos documentos já reassinados quanto dos antigos) e utilize o arquivo de backup JSON pré-rotação (validado pelo SHA-256 registrado no relatório e no checkpoint) para reconciliação ou restauração controlada.

## 4. Autenticação Firebase, Temporalidade X.509 e Política de Revogação (AUD-04 & AUD-07)

- **Avaliação Arquitetural (Verificador Próprio vs `firebase-admin` SDK):**
  - **Prós do verificador próprio atual (`FirebaseIdTokenVerifier`):** zero dependência pesada adicional no bundle runtime ESM, controle determinístico em tempo constante de emissor/audiência/claims e injeção direta de provedores/verificadores para testes locais com RSA-2048/X.509 reais sem acesso de rede.
  - **Limitações em relação ao `firebase-admin` oficial (`getAuth().verifyIdToken(idToken, checkRevoked)`):** o `firebase-admin` integra nativamente ADC/OAuth2 + chamada real ao endpoint Identity Toolkit (`projects.getAccountInfo` / `tokensValidAfterTime`) e renovação automática de `Cache-Control` sem exigir configuração manual externa de `revocationChecker`. Caso o deploy em produção utilize conta de serviço GCP, recomenda-se acoplar `firebase-admin` ao `FirebaseIdTokenRevocationChecker` (ou delegar diretamente `verifyIdToken(token, true)`) mantendo a camada fail-closed de política por operação.
- **Validação X.509 e Temporalidade (`AUD-04` / `AUD-07`):**
  - Certificados `BEGIN CERTIFICATE` obtidos do endpoint oficial do Google são validados via `node:crypto.X509Certificate`: exige-se `validFrom` e `validTo` válidos no instante da verificação (`AUTH_FIREBASE_CERTIFICATE_EXPIRED` / `AUTH_FIREBASE_CERTIFICATE_INVALID` caso contrário).
  - Regras temporais estritas: `auth_time <= iat + clockSkewSeconds` (padrão `clockSkewSeconds = 60`, limite máximo `300`), `iat <= now + clockSkewSeconds` e `exp > now - expClockSkewSeconds` (padrão `expClockSkewSeconds = 0`, limite máximo `60`).
- **Política Explícita de Revogação (`FirebaseRevocationPolicy`):**
  - `MIGRATION_ADMIN`: checagem de revogação **obrigatória** (`checkRevoked: true`); qualquer tentativa de desligar via `checkRevoked: false` é rejeitada com `AUTH_POLICY_VIOLATION` e indisponibilidade de verificador retorna fail-closed `AUTH_FIREBASE_UNAVAILABLE`.
  - `SESSION_EXCHANGE`: na política padrão (`CRITICAL_AND_SESSION`), exige checagem de revogação em `NODE_ENV=production` ou quando `FIREBASE_REQUIRE_REVOCATION_CHECK=true` / `revocationChecker` configurado.
  - `STANDARD_API`: valida sessão `msia_tok` / token conforme política configurada e revalida identidade + revogação imediatamente antes da gravação crítica administrativa.

## 5. Autoridade Administrativa e Consumo Único de Aprovação (AUD-01 & AUD-02)

- **Autoridade Administrativa (`AUD-01`):**
  - `MIGRATION_ADMIN_UIDS` explícita e não vazia é **obrigatória** para emissão de aprovação e execução em `PRODUCTION`.
  - Exige claim específica `MIGRATION_ADMIN` (`firebase.role === 'MIGRATION_ADMIN'` ou `roles` / `migrationAdmin === true`); claims genéricas (`admin: true`, `role: 'ADMIN'`, `role: 'SUPER_ADMIN'`) são rejeitadas explicitamente (`MIGRATION_FORBIDDEN_GENERIC_ADMIN_CLAIM`).
  - Exige `emailVerified === true` (`MIGRATION_FORBIDDEN_UNVERIFIED_EMAIL`).
- **Consumo Único Atômico (`AUD-02`):**
  - Toda `ProductionMigrationAuthorization` inclui `approvalId` e `nonce` único de 128 bits assinados sob o domínio `MIGRATION_PRODUCTION_APPROVAL`.
  - Antes de iniciar qualquer backup ou escrita remota em `PRODUCTION` (`dryRun: false`), o serviço trava em processo e cria atomicamente (`O_CREAT | O_EXCL` / flag `wx`) o diário assinado `<approvalId>.consumption.json` com estado `IN_PROGRESS` (impedindo replay e corridas concorrentes).
  - Em caso de falha parcial, o diário registra `PARTIAL_FAILED`, permitindo retomada controlada (`allowResumeAfterPartialFailure: true`) vinculada exatamente ao mesmo `approvalId`, `nonce`, `approvedByAdminUid`, `sourceFileSha256` e `stateFilePath`. Após a conclusão bem-sucedida, o diário é selado permanentemente como `COMPLETED_CONSUMED`.

## 6. Identidade de Usuário e Sanitização de Logs (AUD-05 & AUD-07)

- **Identidade (`AUD-05`):** removido qualquer fallback (`local-default-user`). Qualquer chamada ao `GameGenerationService` ou serviços de domínio sem `userId` autenticado válido falha com `INVALID_USER_ID`.
- **Sanitização (`AUD-07`):** `redactSensitiveStrings()` remove credenciais, segredos `COMBINATORIAL_AUTH_HMAC_SECRET`, tokens `msia_tok.*`, cabeçalhos `Bearer ...` e JWTs avulsos (`header.payload.signature` em base64url) preservando códigos operacionais de erro, hashes SHA-256 de auditoria e identificadores não sensíveis.

## 7. Cliente de Sessão Autenticada End-to-End no Frontend (Fase 6.2.3)

O módulo `src/security/AuthenticatedSessionClient.ts` governa todo o ciclo de sessão entre o cliente web React e os endpoints protegidos (`/api/combinatorial/*` e `/api/ai/*`):

1. **Troca Criptográfica de Token (`POST /api/combinatorial/auth/session`):**
   - Após autenticação válida no Firebase (`auth.currentUser`), obtém o Firebase ID Token (`RS256`) via `currentUser.getIdToken(forceRefresh)` e negocia um token de sessão efêmero `msia_tok.*` assinado no servidor com a subchave HKDF `SESSION_TOKEN`.
2. **Cache Estritamente em Memória (Zero Web Storage):**
   - Os tokens `msia_tok` são mantidos exclusivamente em estruturas `Map` privadas em memória (`sessionCache` e `inFlightExchanges`), jamais sendo gravados em `localStorage`, `sessionStorage` ou logs.
3. **Deduplicação Concorrente (`inFlightExchanges`):**
   - Chamadas simultâneas para o mesmo `uid` compartilham a mesma promessa de troca de sessão em voo, evitando múltiplas requisições paralelas a `POST /api/combinatorial/auth/session`.
4. **Renovação Transparente em `HTTP 401` com Retry Limitado (Máximo 1 Tentativa):**
   - Ao detectar `HTTP 401` em qualquer chamada autenticada via `fetchWithCombinatorialAuth`, o cliente invalida o `msia_tok` em memória, invoca `currentUser.getIdToken(true)` (`forceRefresh = true`), obtém novo `msia_tok` e repete a requisição original **no máximo 1 vez**, impedindo loops infinitos caso o `401` persista.
5. **Limpeza Determinística em Logout e Troca de Conta:**
   - O listener `subscribeToAuthChanges` invalida imediatamente o cache de sessão e redefine o estado financeiro/carteira em memória sempre que o usuário encerra a sessão (`null`) ou alterna entre contas Firebase (`uid-A -> uid-B`).

