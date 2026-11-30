# Especificação de Segurança e Invariantes (Phase 0 TDD) — MEGA SENA INTELIGENTE AI

## 1. Data Invariants (Invariantes de Segurança e Domínio)

1. **Negação por Padrão (Default Deny):** Toda rota não explicitamente declarada em `firestore.rules` tem leitura e escrita bloqueadas (`allow read, write: if false;`).
2. **Dados Históricos Públicos Somente Leitura (`/contests/{contestId}` e `/statistical_snapshots/{snapshotId}`):**
   - Qualquer cliente pode consultar resultados validados (`validationStatus == 'VALIDATED'`), mas **nenhum cliente** pode criar, atualizar ou excluir concursos ou snapshots estatísticos diretamente via SDK cliente (`allow write: if false;`).
3. **Isolamento Estrito por UID (`/users/{userId}/...`):**
   - Configurações (`config`), jogos experimentais (`generated_games`) e sessões de apostas (`betting_sessions`) pertencem exclusivamente ao `request.auth.uid == userId` com e-mail verificado (`request.auth.token.email_verified == true`).
4. **Integridade Monetária em Centavos:**
   - Todos os campos financeiros (`budgetPerContestCents`, `unitBetPriceCents`, `budgetLimitCents`, `unitPriceCents`, `totalCostCents`, `prizeResultCents`) devem ser números inteiros (`is int`) não negativos, proibindo tipos flutuantes ou negativos.
5. **Integridade de Dezenas da Mega-Sena:**
   - Qualquer lista `numbers` em `GeneratedGame` deve conter exatamente 6 elementos (`size() == 6`), sendo o primeiro elemento validado como `int` entre 1 e 60.
6. **Imutabilidade e Estado Terminal (`BettingSession`):**
   - `userId`, `id` e `createdAt` são imutáveis após a criação.
   - Uma sessão com `status == 'SETTLED'` está em estado terminal e não pode sofrer novas mutações via cliente.
7. **Prevenção de Campos Fantasmas (Shadow Fields):**
   - Todas as criações e atualizações validam estritamente `keys().hasAll(...)` e `keys().hasOnly(...)` e usam `affectedKeys().hasOnly(...)` nas ações de atualização.

---

## 2. The "Dirty Dozen" Payloads (12 Vetores de Ataque Testados)

1. **Payload 01 (Unauthenticated Private Read):** Leitura em `/users/user_123/config/default` com `auth == null` -> `PERMISSION_DENIED`.
2. **Payload 02 (Cross-UID Read / PII & Private Data Leak):** Usuário `user_attacker` tentando ler `/users/user_victim/betting_sessions/sess_1` -> `PERMISSION_DENIED`.
3. **Payload 03 (Public Collection Client Write):** Usuário autenticado tentando gravar um concurso falso em `/contests/9999` -> `PERMISSION_DENIED`.
4. **Payload 04 (Unverified Email Write):** Usuário autenticado com `email_verified: false` tentando criar `/users/user_123/config/default` -> `PERMISSION_DENIED`.
5. **Payload 05 (Identity Spoofing in Payload):** Usuário `user_123` tentando criar documento em `/users/user_123/generated_games/game_1` com `userId: "other_user"` -> `PERMISSION_DENIED`.
6. **Payload 06 (Shadow Field Injection):** Usuário `user_123` enviando campo extra `"isAdmin": true` em `/users/user_123/config/default` -> `PERMISSION_DENIED`.
7. **Payload 07 (Invalid Lottery Numbers Size):** Criação de `GeneratedGame` com 5 ou 7 dezenas (`numbers: [1, 2, 3, 4, 5]`) -> `PERMISSION_DENIED`.
8. **Payload 08 (Negative or Zero Budget in Cents):** Atualização de `UserConfig` com `budgetPerContestCents: -500` -> `PERMISSION_DENIED`.
9. **Payload 09 (Terminal State Mutation):** Tentativa de atualizar uma `BettingSession` cujo `existing().status == 'SETTLED'` -> `PERMISSION_DENIED`.
10. **Payload 10 (Immutable Field Tampering):** Tentativa de alterar `createdAt` ou `userId` durante `update` de `BettingSession` -> `PERMISSION_DENIED`.
11. **Payload 11 (Path ID Poisoning):** Tentativa de criar documento com ID inválido contendo caracteres especiais ou mais de 128 bytes -> `PERMISSION_DENIED`.
12. **Payload 12 (Value Poisoning on Update):** Tentativa de atualizar `selectedStrategy` em `UserConfig` para `"PREVISAO_GARANTIDA"` (fora do enum `['MISTA']`) -> `PERMISSION_DENIED`.
