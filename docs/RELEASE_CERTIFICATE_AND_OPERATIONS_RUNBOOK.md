# MEGA SENA INTELIGENTE AI — CERTIFICADO CONSOLIDADO DE ENCERRAMENTO E RUNBOOK OPERACIONAL DE PRODUÇÃO

**Identificador do Documento:** `RELEASE_CERTIFICATE_V1` / `OPERATIONS_RUNBOOK_V1`  
**Versão do Artefato Auditado:** `8.0.0` (`PRODUCTION_READY_CANDIDATE`)  
**Escopo de Governança:** Fases 1 a 9 (Consolidação Completa, Auditoria de Integridade e Operação Segura)  
**Data da Auditoria:** `2026-11-30` (UTC)

---

## PARTE 1 — CERTIFICADO CONSOLIDADO DE ENCERRAMENTO (`RELEASE_CERTIFICATE_V1`)

### 1.1. Declaração de Aptidão e Escopo Auditado

Este certificado atesta que o repositório **MEGA SENA INTELIGENTE AI** concluiu todas as etapas arquiteturais, funcionais, matemáticas, criptográficas, de acessibilidade e de empacotamento das **Fases 1 a 8**, encontrando-se no estado **`PRODUCTION_READY_CANDIDATE`** com **19/19 suítes Vitest aprovadas (224 testes passando, 0 falhas)**, compilação TypeScript (`tsc --noEmit`), lint (`npx eslint .`), build de produção (`npm run build`) e inicialização do artefato empacotado (`node dist/server.mjs`) verificados sem erros e sem alterações nos **10 artefatos congelados**.

### 1.2. Matriz Completa das Fases 1 a 8

| Fase | Escopo e Entregas Principais | Contratos Arquiteturais e Garantias | Evidências de Teste (Suítes Vitest) |
| :--- | :--- | :--- | :--- |
| **Fase 1 / 1.1 / 1.2** | Fundação Clean Architecture + MVVM, separação Web/Android, modelos de domínio e homologação Firebase (`affable-keep-6c70r`). | Precisão monetária em centavos inteiros (`MonetaryCents`), separação de camadas (`core`, `domain`, `data`, `application`, `presentation`), zero uso de ponto flutuante em valores financeiros. | `src/testing/phase1.test.ts` (10 testes) |
| **Fase 2** | Navegação mobile-first de 5 áreas (`Início`, `Estatísticas`, `Gerar jogos`, `Meus jogos`, `Financeiro`), overlays secundários e 14 componentes reutilizáveis. | Controle determinístico de estado (`Phase2StateController`), tema escuro/claro, áreas de toque `>= 44px`, estados de UI consistentes. | `src/testing/phase2.test.ts` (10 testes) |
| **Fase 3 / 3.1 / 3.1.1 / 3.1.2 / 3.1.3** | Base oficial CAIXA (#1 a #3080), reconciliação do Concurso #1500, cache atômico + backup SHA-256, API paginada e empacotamento autônomo (`dist/server.mjs` + `dist/backend-core.mjs` + `dist/data/`). | 3.080 concursos validados sem lacunas nem duplicidades, 6 dezenas ordenadas `[1..60]`, 3.080 hashes SHA-256 verificados, execução isolada sem bind mount, bloqueio de acesso a arquivos internos (`/data/*`, `.env`, backups). | `src/testing/phase3.test.ts` (17), `firestore.rules.test.ts` (8, incluindo Cloud Firestore remoto real), `src/phase3_1.test.ts` (15), `src/phase3_1_1.test.ts` (12), `src/phase3_1_2.test.ts` (15), `src/phase3_1_3.test.ts` (6) |
| **Fase 4** | Motor Estatístico Determinístico (`StatisticalEngine` e `StatisticalClassifier` — congelados), frequências, atrasos, coocorrências e janelas históricas. | Cálculos 100% determinísticos sobre concursos oficiais validados, imutabilidade do cache oficial, aviso de rigor científico ($C(60,6) = 50.063.860$). | `src/phase4.test.ts` |
| **Fase 5 / 5.1** | Motor Combinatório (`CombinatorialGameEngine` — congelado), orçamento estrito em centavos, filtros de composição/diversificação, persistência durável isolada por `uid` e guarda de autenticação (`CombinatorialAuthGuard`). | Geração determinística reproduzível por `seed`, carteira isolada por usuário autenticado, integridade SHA-256 por registro e recuperação após reinício. | `src/phase5.test.ts` (14), `src/phase5_1.test.ts` (13) |
| **Fase 6 / 6.1 / 6.2 / 6.2.2 / 6.2.2.4 / 6.2.3** | Motor de IA Explicativa (`ExplainableAiEngine`), neutralização de falácia do apostador e prompt injection, persistência assinada HMAC (local e Firestore), remediação AUD-01 a AUD-07 e sessão end-to-end no frontend (`AuthenticatedSessionClient`). | HKDF-SHA256 por domínio isolado, verificação X.509 `validFrom`/`validTo` + revogação Firebase, aprovação single-use (`approvalId + nonce`), rotação Firestore com `dryRun=true` padrão, zero `local-default-user`, `msia_tok` estritamente em memória com renovação automática em HTTP `401` (máx. 1 retry). | `src/phase6.test.ts`, `src/phase6_1.test.ts`, `src/phase6_2.test.ts`, `src/phase6_2_2.test.ts` (10), `src/phase6_2_2_4.test.ts` (7), `src/phase6_2_3.test.ts` (6) |
| **Fase 7** | Motor de Simulações Retrospectivas e Backtesting Walk-Forward Causal (`WalkForwardBacktestEngine`, `BacktestService`, `BacktestHistoryRepository`, `Phase7BacktestingScreen`). | Invariante absoluto de **Zero Data Leakage** ($H_{t-1} = \{c \mid c.\text{contestNumber} < t\}$), prova criptográfica `causalWindowSha256` / `causalChainSha256`, determinismo bit-a-bit (`reportSha256`), contabilidade exata `BigInt` em centavos, comparação contra Baseline Aleatório Uniforme Determinístico e domínio HKDF `BACKTESTING_HISTORY`. | `src/phase7_backtesting.test.ts` (4) |
| **Fase 8** | Consolidação Mobile-First / PWA (`manifest.webmanifest`, ícones PNG/SVG, `public/sw.js`, `PWAInstallButton`, `OfflineBanner`), Acessibilidade WCAG AA, Hardening HTTP, `GET /api/health/readiness` e `ProductionReadinessAuditor`. | Service Worker proibido de fazer cache de `/api/*`, `Authorization` e `msia_tok`; `safe-area-inset-top/bottom`; áreas de toque `>= 44x44px`; foco visível `:focus-visible`; cabeçalhos `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy` e `Cache-Control: no-store`; auditoria pré-produção *fail-closed*. | `src/phase8_readiness.test.ts` (4) |

**Total Consolidado de Validação:** 19 arquivos de teste aprovados (`19/19`), `224` testes passando, `0` falhas (`1` teste opcional de emulador local do Firestore em `firestore.rules.test.ts` ignorado quando nenhum emulador local está em execução; o teste real contra a instância remota Cloud Firestore executou e passou).

---

### 1.3. Tabela Oficial dos 10 Artefatos Congelados (Hashes SHA-256 Recalculados na Auditoria)

| # | Artefato Congelado | SHA-256 Esperado | SHA-256 Verificado | Situação |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `data/official_caixa_contests_cache.json` | `f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a` | `f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a` | **Íntegro** |
| 2 | `data/official_caixa_contests_cache.backup.json` | `f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a` | `f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a` | **Íntegro** |
| 3 | `src/domain/statistics/StatisticalEngine.ts` | `f3472360a658af669ab448483f57e848b9e335d3053b1be12f0247c0310e8028` | `f3472360a658af669ab448483f57e848b9e335d3053b1be12f0247c0310e8028` | **Íntegro** |
| 4 | `src/domain/statistics/StatisticalClassifier.ts` | `8bc790dbd220ad954b02c1daf5906507be47fb735954e7879064462c3250c994` | `8bc790dbd220ad954b02c1daf5906507be47fb735954e7879064462c3250c994` | **Íntegro** |
| 5 | `src/domain/combinatorial/CombinatorialGameEngine.ts` | `9274a6fe31153d326f12bccad997537a1279c75d02efe5cc6d3bc431b83c3398` | `9274a6fe31153d326f12bccad997537a1279c75d02efe5cc6d3bc431b83c3398` | **Íntegro** |
| 6 | `firestore.rules` | `a128a1b03a3850f9ad949425664d0be7984a8bebcc61c8d2dababffeb6560d8d` | `a128a1b03a3850f9ad949425664d0be7984a8bebcc61c8d2dababffeb6560d8d` | **Íntegro** |
| 7 | `firebase.json` | `31ff3407b35f62d2abd8b1829a76803e93745f03a33181326b3356e310ce2691` | `31ff3407b35f62d2abd8b1829a76803e93745f03a33181326b3356e310ce2691` | **Íntegro** |
| 8 | `scripts/packageProductionArtifact.mjs` | `3a1f9ccc56c60fda1f9503b867367beeb46491f322dd8db5e557760124653e2f` | `3a1f9ccc56c60fda1f9503b867367beeb46491f322dd8db5e557760124653e2f` | **Íntegro** |
| 9 | `src/phase3_1_3.test.ts` | `a65541acf631c28a491e183d53f1f610fdc827006cb0cfc6bda3ef1dc9e502ab` | `a65541acf631c28a491e183d53f1f610fdc827006cb0cfc6bda3ef1dc9e502ab` | **Íntegro** |
| 10 | `package.json` | `b98c72229624750e1d36e1dccd3706b58f7ea5796e66110ad99949d3cdc4538d` | `b98c72229624750e1d36e1dccd3706b58f7ea5796e66110ad99949d3cdc4538d` | **Íntegro** |

---

### 1.4. Declaração de Conformidade de Segurança e Rigor Científico

1. **Separação Criptográfica HKDF-SHA256 em 5 Domínios Isolados (`src/security/ServerHmacKeyManager.ts`):**
   - O segredo mestre `COMBINATORIAL_AUTH_HMAC_SECRET` nunca é usado diretamente; todas as assinaturas derivam subchaves de 256 bits via `crypto.hkdfSync('sha256', masterSecret, 'megasena-inteligente-ai:hkdf-sha256:v1', info, 32)`:
     1. `SESSION_TOKEN` (`msia:hmac:v1:domain:session-token`) — sessões `msia_tok`.
     2. `AI_AUDIT_AND_CHAT` (`msia:hmac:v1:domain:ai-audit-and-chat`) — auditoria e threads da IA Explicativa.
     3. `MIGRATION_PRODUCTION_APPROVAL` (`msia:hmac:v1:domain:migration-production-approval`) — aprovações single-use administrativas.
     4. `MIGRATION_EXECUTION_STATE` (`msia:hmac:v1:domain:migration-execution-state`) — diários de estado e checkpoints.
     5. `BACKTESTING_HISTORY` (`msia:hmac:v1:domain:backtesting-history`) — histórico de simulações causais por `uid`.
   - Bloqueio *fail-closed* caso o segredo esteja ausente, vazio, com menos de 32 caracteres, baixa entropia de Shannon (`< 3.0 bits/char`), menos de 10 caracteres distintos ou padrões fracos.
2. **Validação Firebase RS256, Temporalidade X.509 e Política de Revogação (`src/security/FirebaseIdTokenVerifier.ts`):**
   - Verificação criptográfica de assinatura, `aud`, `iss`, `sub`, `iat`, `auth_time`, `exp` e janela temporal `validFrom`/`validTo` de cada certificado X.509 (`node:crypto.X509Certificate`).
   - Checagem de revogação obrigatória em operações administrativas (`MIGRATION_ADMIN`) e política explícita para emissão de sessão em produção (`CRITICAL_AND_SESSION`).
3. **Autorização Administrativa Single-Use e Isolamento de Identidade (`AiPersistenceMigrationService`, `GameGenerationService`, `BacktestService`):**
   - Operações administrativas exigem `MIGRATION_ADMIN_UIDS` explícita e não vazia em produção, claim específica `MIGRATION_ADMIN` (rejeitando claims genéricas), `emailVerified === true` e consumo atômico único (`O_CREAT | O_EXCL`) de `approvalId + nonce`.
   - Zero fallback `local-default-user`: qualquer identidade ausente ou inválida falha com `INVALID_USER_ID`, e todos os endpoints autenticados derivam `uid` exclusivamente da sessão verificada no servidor (bloqueando spoofing de `x-user-id` e acesso cross-user).
4. **Isolamento de Cache no Navegador, Service Worker e Cabeçalhos HTTP (`public/sw.js`, `AuthenticatedSessionClient.ts`, `server.ts`):**
   - Tokens `msia_tok` residem apenas em memória JavaScript (zero escrita em `localStorage`/`sessionStorage`), com limpeza automática em logout e troca de conta.
   - `public/sw.js` faz cache apenas de ativos estáticos versionados do shell e **jamais** intercepta para escrita em `CacheStorage` rotas `/api/*` (`/api/combinatorial/*`, `/api/ai/*`, `/api/backtesting/*`, `/api/lottery/*`, `/api/statistics/*`, `/api/health/*`), requisições não-`GET`, cabeçalhos `Authorization`, tokens `msia_tok` ou origens externas.
   - Express aplica `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, desativa `X-Powered-By`, e define `Cache-Control: no-store, no-cache, must-revalidate, private` + `Pragma: no-cache` em todas as rotas `/api/combinatorial/*`, `/api/ai/*`, `/api/backtesting/*` e `/api/health/readiness`.
5. **Rigor Científico e Matemático:**
   - Todos os cálculos combinatórios, estatísticos, explicações de IA e simulações walk-forward preservam o espaço amostral $C(60, 6) = 50.063.860$, probabilidade exata de jogo simples $P(\text{Sena}) = \frac{1}{50.063.860}$ e ausência de qualquer promessa de previsão ou aumento de probabilidade futura.

---

## PARTE 2 — RUNBOOK OPERACIONAL DE PRODUÇÃO (`OPERATIONS_RUNBOOK`)

> **Atenção:** Operações reais de deploy, escrita em produção, rotação de chaves e alterações de segredos exigem autorização operacional explícita. Nunca registre valores reais de segredos em logs, tickets, repositórios ou comandos compartilhados.

### 2.1. Checklist Obrigatório Pré-Deploy

Execute todos os itens abaixo **antes** de promover o artefato para o ambiente de produção:

- [ ] **1. Gerar `COMBINATORIAL_AUTH_HMAC_SECRET` com `>= 256 bits` de entropia** diretamente no cofre/gerenciador de segredos (Secret Manager):
  ```bash
  openssl rand -base64 32
  # Alternativa equivalente (384 bits em base64url):
  node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
  ```
- [ ] **2. Configurar `MIGRATION_ADMIN_UIDS` explicitamente** com a lista separada por vírgula dos Firebase UIDs administrativos autorizados (cada conta deve possuir custom claim `MIGRATION_ADMIN` e `emailVerified: true`).
- [ ] **3. Conferir variáveis de ambiente de produção no runtime alvo:**
  - `NODE_ENV=production`
  - `PORT=3000` (ou porta injetada pelo orquestrador)
  - `COMBINATORIAL_AUTH_HMAC_SECRET` (injetada via Secret Manager; nunca vazia nem em arquivo commitado)
  - `MIGRATION_ADMIN_UIDS` (obrigatória e não vazia em produção)
  - `FIREBASE_PROJECT_ID` (alinhada ao projeto homologado `affable-keep-6c70r` ou projeto de produção aprovado)
  - `FIREBASE_CHECK_REVOKED=true` (recomendado em produção com credenciais/verificador de revogação ativo)
  - `GEMINI_API_KEY` (opcional; se ausente, o motor de IA opera em modo determinístico local sem quebrar o serviço)
- [ ] **4. Executar build limpo e validar a suíte completa em CI/staging:**
  ```bash
  npm run build
  npm run lint
  npx eslint .
  npx vitest run
  ```
- [ ] **5. Executar o `ProductionReadinessAuditor` em modo *fail-closed*:**
  ```bash
  NODE_ENV=production \
  node --input-type=module -e "
    import { ProductionReadinessAuditor } from './dist/backend-core.mjs';
    const report = ProductionReadinessAuditor.assertProductionReady({ rootDir: process.cwd(), env: process.env });
    console.log(JSON.stringify({ verdict: report.verdict, passed: report.passed, frozenCount: report.frozenArtifacts.length, checks: report.checks.map(c => ({ id: c.id, passed: c.passed, code: c.code })) }, null, 2));
  "
  ```
  - **Critério de aprovação:** `"verdict": "PRODUCTION_READY_CANDIDATE"`, `"passed": true`, `frozenCount: 10` e `0` `failureCodes`.
- [ ] **6. Confirmar hashes SHA-256 dos 10 artefatos congelados:**
  ```bash
  sha256sum \
    data/official_caixa_contests_cache.json \
    data/official_caixa_contests_cache.backup.json \
    src/domain/statistics/StatisticalEngine.ts \
    src/domain/statistics/StatisticalClassifier.ts \
    src/domain/combinatorial/CombinatorialGameEngine.ts \
    firestore.rules \
    firebase.json \
    scripts/packageProductionArtifact.mjs \
    src/phase3_1_3.test.ts \
    package.json
  ```

---

### 2.2. Procedimento de Inicialização e Verificação Pós-Deploy

1. **Inicialização do artefato empacotado (`dist/server.mjs`):**
   ```bash
   NODE_ENV=production node dist/server.mjs
   ```
   - O processo executa `CombinatorialAuthGuard.assertHmacConfigured()` antes de abrir a porta HTTP. Caso `COMBINATORIAL_AUTH_HMAC_SECRET` esteja ausente ou fraca, o processo encerra imediatamente com código de saída diferente de zero (*fail-closed*).
2. **Validação de Prontidão Operacional (`GET /api/health/readiness`):**
   ```bash
   curl -i https://<HOST_PRODUCAO>/api/health/readiness
   ```
   - **Esperado:**
     - HTTP `200 OK`
     - Cabeçalhos: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cache-Control: no-store, no-cache, must-revalidate, private`, sem `X-Powered-By`.
     - Corpo JSON: `"status": "READY"`, `"artifactVersion": "8.0.0"`, `officialHistoryCache.validatedContestsCount >= 3080`, `hkdfKeyManager.configured: true`, `hkdfKeyManager.isolatedDomainsCount: 5`, `aiEngine.status: "OPERATIONAL"`, `backtestingEngine.zeroDataLeakageEnforced: true`.
3. **Validação do Histórico Oficial e do Motor de IA:**
   ```bash
   curl -s https://<HOST_PRODUCAO>/api/lottery/summary
   curl -s https://<HOST_PRODUCAO>/api/ai/health
   ```
   - Confirmar `validatedContestsCount >= 3080`, `localIntegrityStatus: "HEALTHY_COMPLETE"` e `ai/health` retornando `status: "OPERATIONAL"`.
4. **Validação dos Ativos PWA e Bloqueio Fail-Closed de Rotas Autenticadas:**
   ```bash
   curl -I https://<HOST_PRODUCAO>/manifest.webmanifest
   curl -I https://<HOST_PRODUCAO>/sw.js
   curl -i https://<HOST_PRODUCAO>/api/backtesting/history
   ```
   - `/manifest.webmanifest`: HTTP `200` com `Content-Type: application/manifest+json; charset=utf-8`.
   - `/sw.js`: HTTP `200` com `Cache-Control: no-cache`.
   - `/api/backtesting/history` sem token: HTTP `401 Unauthorized` com `Cache-Control: no-store`.

---

### 2.3. Procedimento de Rotação Controlada de Chaves HMAC

Para rotacionar `COMBINATORIAL_AUTH_HMAC_SECRET` (`S_antigo` $\rightarrow$ `S_novo`) sem interromper sessões válidas nem invalidar documentos assinados no Firestore ou em disco:

1. **Etapa 1 — Ativação de Verificação Dual (Zero Downtime):**
   - Gere `S_novo` no Secret Manager (`>= 256 bits`).
   - Mova `S_antigo` para `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS` (lista separada por vírgula caso existam múltiplas chaves em transição).
   - Atualize `COMBINATORIAL_AUTH_HMAC_SECRET` para `S_novo` e reinicie as instâncias de forma controlada (rolling restart).
   - A partir deste instante, todas as novas assinaturas utilizam exclusivamente as subchaves HKDF derivadas de `S_novo`, enquanto verificações aceitam tanto `S_novo` quanto `S_antigo`.
2. **Etapa 2 — Inspeção Obrigatória em `dryRun: true`:**
   - Execute `FirestoreHmacRotationService.rotateCollectionHmacSignatures(...)` com `dryRun: true` (padrão obrigatório) para paginar `aiAuditRecords` e `aiConversations` por `__name__` ASC e inventariar quantos documentos ainda utilizam chaves anteriores ou apresentam adulteração.
   - Verifique que `tamperedDocumentsCount === 0` antes de prosseguir; investigue qualquer documento adulterado antes de reescrever.
3. **Etapa 3 — Reassinatura Controlada em Lotes (com Backup, Checkpoint e Concorrência Otimista):**
   - Mediante autorização administrativa explícita (`MIGRATION_ADMIN_UIDS`, claim `MIGRATION_ADMIN`, `emailVerified: true`), execute a rotação em lotes com criação prévia de backup JSON + hash SHA-256 e diário assinado (`MIGRATION_EXECUTION_STATE`) para retomada idempotente (`allowResumeAfterPartialFailure: true`).
   - Em armazenamentos locais HMAC (`AiAuditRepository`), execute `rotateStoreHmacSignatures(...)` para regravar atomicamente os registros sob a subchave HKDF ativa.
4. **Etapa 4 — Verificação do Gate `safeToRetirePreviousKeys` e Aposentadoria da Chave Antiga:**
   - O `FirestoreHmacRotationService` revalida toda a coleção usando **exclusivamente** a subchave ativa (`previousSecrets: []`, `allowLegacyMasterKeyTransition: false`).
   - **Regra obrigatória de segurança:** somente remova `S_antigo` de `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS` quando:
     1. O relatório de rotação retornar **`safeToRetirePreviousKeys === true`** (`remainingPreviousKeyDocumentsCount === 0` e `tamperedDocumentsCount === 0`); **E**
     2. Tiver decorrido no mínimo o TTL máximo de sessão `msia_tok` (`24 horas`) desde o rollout de `S_novo`, evitando desconexões abruptas de sessões emitidas por `S_antigo`.

---

### 2.4. Procedimento de Rollback Imediato em Caso de Incidente

Em caso de degradação pós-deploy (`GET /api/health/readiness` retornando HTTP `503` ou falha crítica em produção):

1. **Rollback de Artefato / Revisão da Aplicação:**
   - Reverta imediatamente o tráfego para a revisão anterior validada (ou imagem/tag de artefato anterior com `dist/server.mjs` + `dist/backend-core.mjs` + `dist/data/` íntegros).
2. **Preservação Criptográfica Durante Rollback de Rotação HMAC:**
   - **Nunca descarte** `S_antigo` nem `S_novo` durante um incidente de rotação: mantenha ambos configurados entre `COMBINATORIAL_AUTH_HMAC_SECRET` e `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS` para garantir leitura contínua tanto de documentos já reassinados quanto de documentos antigos.
   - Caso seja necessária restauração de documentos no Firestore, utilize o arquivo de backup pré-rotação gerado pelo `FirestoreHmacRotationService` somente após recalcular e confirmar o seu hash SHA-256 contra o relatório/checkpoint assinado.
3. **Recuperação do Cache Oficial de Concursos (se corrompido em disco):**
   - O `PersistentOfficialHistoryStore` realiza fallback automático para `data/official_caixa_contests_cache.backup.json` e valida os 3.080 hashes SHA-256. Caso ambos os arquivos locais tenham sido comprometidos no host, restaure o artefato congelado cujo SHA-256 é `f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a`.
4. **Verificação Pós-Rollback:**
   - Repita as sondas da Seção 2.2 (`GET /api/health/readiness` → `200 READY`, `GET /api/lottery/summary` → `3080` concursos `HEALTHY_COMPLETE`, `GET /api/backtesting/history` sem token → `401`) e registre o incidente para análise de causa raiz antes de nova janela de release.
