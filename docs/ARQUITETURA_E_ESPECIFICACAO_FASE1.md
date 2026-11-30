# MEGA SENA INTELIGENTE AI — Documentação Técnica da Fase 1/10

## 1. Arquitetura do Sistema (9 Módulos Lógicos)

O aplicativo foi arquitetado seguindo **Clean Architecture + MVVM (Model-View-ViewModel)** com fluxo de dados unidirecional e separação estrita em 9 módulos lógicos:

1. **`core`**: Configurações iniciais do produto (`INITIAL_PRODUCT_CONFIG`), enums de domínio e controle financeiro estrito em centavos inteiros (`MonetaryCents`), proibindo `Float`/`Double` para valores monetários.
2. **`data`**: Implementação do padrão Repository (`FirestoreContestRepository`, `FirestoreStatisticalSnapshotRepository`, `FirestoreUserBudgetRepository`) e validador de importação idempotente (`OfficialResultImporterService`).
3. **`domain`**: Entidades imutáveis (`Concurso`, `StatisticalSnapshot`, `GeneratedGame`, `BettingSession`), validadores determinísticos (`DomainValidators`), contratos de repositórios (`RepositoryContracts`) e contratos de serviços futuros (`FutureServiceContracts`).
4. **`presentation`**: Camada visual Material Design 3 e ViewModel (`useAppViewModel` / `MegaSenaComposeApp`) sem nenhum cálculo estatístico embutido nos componentes visuais.
5. **`navigation`**: Grafo de navegação Single-Activity preparado para os 9 módulos obrigatórios (`Início`, `Estatísticas`, `Quentes`, `Frias`, `Gerador`, `Simulador`, `Histórico`, `Minhas apostas`, `Configurações`).
6. **`analytics`**: Contratos e invariantes do motor estatístico determinístico (`StatisticalEngineContract`).
7. **`firebase`**: Inicialização do Firebase Authentication, Cloud Firestore, App Check, AI Logic e tratador estruturado de erros (`FirestoreErrorInfo`).
8. **`security`**: Guardas de isolamento por UID (`SecurityGuard`), prevenção contra ID Poisoning, verificação SHA-256 e regras `firestore.rules` com negação por padrão (Zero-Trust ABAC).
9. **`testing`**: Suíte de testes unitários cobrindo todas as validações de dezenas, duplicidade, orçamento em centavos, ausência de dados e regras de segurança.

---

## 2. Documentação das Entidades do Banco de Dados (Cloud Firestore)

- **`/contests/{contestId}` (`Concurso`)**:
  - Campos: `contestId`, `contestDate`, `numbers` (6 inteiros distintos 01..60), `source`, `importedAt`, `validatedAt`, `validationStatus` (`VALIDATED` | `PENDING_VALIDATION` | `REJECTED`), `sourceHash` (SHA-256).
  - Acesso: Público somente para leitura de registros `VALIDATED`; escrita de clientes bloqueada (`allow write: if false`).
- **`/statistical_snapshots/{snapshotId}` (`StatisticalSnapshot`)**:
  - Campos: `id`, `contestCutoff`, `analysisWindow`, `frequencyByNumber`, `currentDelayByNumber`, `categoryByNumber`, `calculatedAt`, `algorithmVersion`.
  - Acesso: Público somente para leitura; escrita de clientes bloqueada.
- **`/users/{userId}/config/{configId}` (`UserConfig`)**:
  - Campos: `userId`, `budgetPerContestCents`, `unitBetPriceCents`, `selectedStrategy`, `hotMin`, `hotMax`, `midMin`, `midMax`, `coldMin`, `coldMax`, `updatedAt`.
  - Acesso: Isolado estritamente por `request.auth.uid == userId` com e-mail verificado.
- **`/users/{userId}/generated_games/{gameId}` (`GeneratedGame`)**:
  - Campos: `id`, `userId`, `contestTarget`, `numbers`, `strategy`, `generationParameters`, `generatedAt`, `budgetReferenceCents`.
  - Acesso: Isolado estritamente por `request.auth.uid == userId`.
- **`/users/{userId}/betting_sessions/{sessionId}` (`BettingSession`)**:
  - Campos: `id`, `userId`, `contestId`, `budgetLimitCents`, `unitPriceCents`, `games`, `totalCostCents`, `actualResult`, `prizeResultCents`, `status` (`OPEN` | `SETTLED`), `createdAt`.
  - Acesso: Isolado por `request.auth.uid == userId`, com trava de imutabilidade quando `status == 'SETTLED'`.

---

## 3. Regras Matemáticas e de Integridade Estatística

1. **Equiprobabilidade Combinatória**: O universo da Mega-Sena possui $\binom{60}{6} = 50.063.860$ combinações válidas de 6 dezenas. Cada combinação individual possui probabilidade exata de $\frac{1}{50.063.860}$ em qualquer sorteio.
2. **Independência Estocástica**: O atraso atual ($A_i$) e a frequência observada ($F_i$) são métricas descritivas do passado dentro da janela analisada (`ALL_HISTORY`, `LAST_50`, `LAST_100`, `LAST_200`) e nunca alteram a probabilidade física do próximo sorteio.
3. **Prevenção de Vazamento Temporal (Zero Data Leakage)**: Toda análise ou simulação retrospectiva parametrizada por um concurso de corte $T$ (`contestCutoff`) proíbe estritamente a leitura de qualquer concurso com `contestId` $> T$.
4. **Aritmética Monetária Inteira**: Valores financeiros são operados exclusivamente em centavos inteiros ($R\$ 30,00 = 3000\text{ centavos}$), eliminando erros de representação binária IEEE 754 (`Float`/`Double`).
