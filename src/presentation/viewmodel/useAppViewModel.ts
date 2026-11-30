/**
 * MÓDULO 4: PRESENTATION — ViewModel Central (Arquitetura MVVM + Unidirectional Data Flow)
 *
 * Separa completamente o estado da interface, chamadas aos repositórios,
 * autenticação Firebase e validação de orçamento dos componentes visuais.
 */

import { User } from 'firebase/auth';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  HistoricalSyncState,
  INITIAL_PRODUCT_CONFIG,
  StrategyType,
} from '../../core/AppConfig';
import { BudgetAllocationSummary, MonetaryCents } from '../../core/MonetaryValue';
import { OfficialResultImporterService } from '../../data/importers/OfficialResultImporterContract';
import {
  FirestoreContestRepository,
  FirestoreUserBudgetRepository,
} from '../../data/repositories/Phase1Repositories';
import { Concurso } from '../../domain/models/Entities';
import { ImportBatchReport } from '../../domain/services/FutureServiceContracts';
import { DomainValidators, ValidationOutcome } from '../../domain/validators/DomainValidators';
import {
  FirebaseConnectionDiag,
  signInWithGooglePopup,
  signOutUser,
  subscribeToAuthChanges,
  testFirestoreConnection,
} from '../../firebase/firebaseClient';
import { AppModuleRoute } from '../../navigation/AppNavigation';
import { SecurityGuard } from '../../security/SecurityGuard';

export interface AppUiState {
  readonly activeRoute: AppModuleRoute;
  readonly isLoadingInitialState: boolean;
  readonly authErrorMessage: string | null;
  readonly operationFeedback: string | null;
  readonly currentUser: User | null;
  readonly firebaseDiag: FirebaseConnectionDiag | null;
  readonly latestValidatedContest: Concurso | null;
  readonly validatedContestCount: number;
  readonly historicalSyncState: HistoricalSyncState;
  readonly configuredBudgetCents: number;
  readonly unitBetPriceCents: number;
  readonly budgetAllocation: BudgetAllocationSummary;
  readonly selectedStrategy: StrategyType;
  readonly lastValidationPlaygroundOutcome: ValidationOutcome | null;
  readonly lastImportContractReport: ImportBatchReport | null;
}

export function useAppViewModel() {
  const contestRepository = useMemo(() => new FirestoreContestRepository(), []);
  const userBudgetRepository = useMemo(() => new FirestoreUserBudgetRepository(), []);
  const importerService = useMemo(() => new OfficialResultImporterService(), []);

  const [activeRoute, setActiveRoute] = useState<AppModuleRoute>(AppModuleRoute.INICIO);
  const [isLoadingInitialState, setIsLoadingInitialState] = useState<boolean>(true);
  const [authErrorMessage, setAuthErrorMessage] = useState<string | null>(null);
  const [operationFeedback, setOperationFeedback] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [firebaseDiag, setFirebaseDiag] = useState<FirebaseConnectionDiag | null>(null);
  const [latestValidatedContest, setLatestValidatedContest] = useState<Concurso | null>(null);
  const [validatedContestCount, setValidatedContestCount] = useState<number>(0);

  const [configuredBudgetCents, setConfiguredBudgetCents] = useState<number>(
    INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents
  );
  const [unitBetPriceCents, setUnitBetPriceCents] = useState<number>(
    INITIAL_PRODUCT_CONFIG.currentUnitBetPriceCents ?? 500
  );

  const [lastValidationPlaygroundOutcome, setLastValidationPlaygroundOutcome] =
    useState<ValidationOutcome | null>(null);
  const [lastImportContractReport, setLastImportContractReport] =
    useState<ImportBatchReport | null>(null);

  // Inicialização de conexão e leitura inicial sem dados fictícios
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      setIsLoadingInitialState(true);
      try {
        const [diag, latestContest, totalCount] = await Promise.all([
          testFirestoreConnection(),
          contestRepository.getLatestValidatedContest(),
          contestRepository.getValidatedContestCount(),
        ]);

        if (!mounted) return;
        setFirebaseDiag(diag);
        setLatestValidatedContest(latestContest);
        setValidatedContestCount(totalCount);
      } catch (err) {
        if (!mounted) return;
        setAuthErrorMessage(
          err instanceof Error ? err.message : 'Erro ao inicializar comunicação com o banco.'
        );
      } finally {
        if (mounted) {
          setIsLoadingInitialState(false);
        }
      }
    }

    bootstrap();

    const unsubscribeAuth = subscribeToAuthChanges(async (user) => {
      if (!mounted) return;
      setCurrentUser(user);
      if (user) {
        try {
          const savedBudget = await userBudgetRepository.getUserBudgetCents(user.uid);
          if (mounted) {
            setConfiguredBudgetCents(savedBudget);
          }
        } catch {
          // Mantém orçamento inicial R$ 30,00 (3000 centavos) caso documento ainda não exista
        }
      } else {
        setConfiguredBudgetCents(INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents);
      }
    });

    return () => {
      mounted = false;
      unsubscribeAuth();
    };
  }, [contestRepository, userBudgetRepository]);

  const historicalSyncState: HistoricalSyncState = useMemo(() => {
    if (latestValidatedContest && validatedContestCount > 0) {
      return HistoricalSyncState.SYNCHRONIZED;
    }
    return HistoricalSyncState.AWAITING_OFFICIAL_IMPORT;
  }, [latestValidatedContest, validatedContestCount]);

  const budgetAllocation: BudgetAllocationSummary = useMemo(() => {
    return MonetaryCents.calculateBudgetCapacity(configuredBudgetCents, unitBetPriceCents);
  }, [configuredBudgetCents, unitBetPriceCents]);

  const navigateTo = useCallback((route: AppModuleRoute) => {
    setActiveRoute(route);
    setAuthErrorMessage(null);
    setOperationFeedback(null);
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthErrorMessage(null);
    setOperationFeedback(null);
    try {
      await signInWithGooglePopup();
      setOperationFeedback('Autenticação realizada com sucesso via Google Auth.');
    } catch (err) {
      setAuthErrorMessage(
        err instanceof Error
          ? `Falha na autenticação Firebase: ${err.message}`
          : 'Não foi possível concluir o login.'
      );
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthErrorMessage(null);
    setOperationFeedback(null);
    try {
      await signOutUser();
      setOperationFeedback('Sessão encerrada com segurança.');
    } catch (err) {
      setAuthErrorMessage(
        err instanceof Error ? err.message : 'Erro ao encerrar sessão.'
      );
    }
  }, []);

  const updateBudgetFromBrlInput = useCallback(
    async (brlInput: string, unitPriceBrlInput: string) => {
      setAuthErrorMessage(null);
      setOperationFeedback(null);
      try {
        const parsedBudgetCents = MonetaryCents.parseBrlStringToCents(brlInput).toCents();
        const parsedUnitCents = MonetaryCents.parseBrlStringToCents(unitPriceBrlInput).toCents();

        const validation = DomainValidators.validateBudgetConfiguration(
          parsedBudgetCents,
          parsedUnitCents
        );
        if (!validation.valid) {
          setAuthErrorMessage(validation.errors.join(' '));
          return;
        }

        setConfiguredBudgetCents(parsedBudgetCents);
        setUnitBetPriceCents(parsedUnitCents);

        if (currentUser) {
          await userBudgetRepository.updateUserBudgetCents(currentUser.uid, parsedBudgetCents);
          setOperationFeedback(
            `Orçamento atualizado e sincronizado no Cloud Firestore (${MonetaryCents.fromCents(
              parsedBudgetCents
            ).formatBRL()} / ${parsedBudgetCents} centavos).`
          );
        } else {
          setOperationFeedback(
            `Orçamento atualizado na sessão local (${MonetaryCents.fromCents(
              parsedBudgetCents
            ).formatBRL()} / ${parsedBudgetCents} centavos). Autentique-se para persistir no Firestore.`
          );
        }
      } catch (err) {
        setAuthErrorMessage(
          err instanceof Error ? err.message : 'Valor monetário inválido.'
        );
      }
    },
    [currentUser, userBudgetRepository]
  );

  const runSixNumbersValidationCheck = useCallback((rawInput: string) => {
    const parts = rawInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number(s));

    const outcome = DomainValidators.validateSixNumbers(parts);
    setLastValidationPlaygroundOutcome(outcome);
  }, []);

  const verifyImportContractIdempotency = useCallback(async () => {
    const sampleHash = SecurityGuard.computeDeterministicHexDigest(
      'CONCURSO_ESTRUTURAL_TESTE_CONTRATO'
    );
    const report = await importerService.validateAndStageImport(
      [
        {
          contestId: 1,
          contestDate: '1996-03-11',
          numbers: [4, 5, 30, 33, 41, 52],
          sourceUrlOrIdentifier: 'CONTRATO_VALIDACAO_ESTRUTURAL_NAO_PERSISTIDO',
          rawPayloadHash: sampleHash,
        },
        // Mesmo concurso e mesmo hash repetido para comprovar idempotência
        {
          contestId: 1,
          contestDate: '1996-03-11',
          numbers: [4, 5, 30, 33, 41, 52],
          sourceUrlOrIdentifier: 'CONTRATO_VALIDACAO_ESTRUTURAL_NAO_PERSISTIDO',
          rawPayloadHash: sampleHash,
        },
      ],
      [],
      false // Não verificado -> deve marcar como PENDING_VALIDATION e não persistir como oficial
    );
    setLastImportContractReport(report);
  }, [importerService]);

  const state: AppUiState = {
    activeRoute,
    isLoadingInitialState,
    authErrorMessage,
    operationFeedback,
    currentUser,
    firebaseDiag,
    latestValidatedContest,
    validatedContestCount,
    historicalSyncState,
    configuredBudgetCents,
    unitBetPriceCents,
    budgetAllocation,
    selectedStrategy: INITIAL_PRODUCT_CONFIG.primaryStrategy,
    lastValidationPlaygroundOutcome,
    lastImportContractReport,
  };

  return {
    state,
    actions: {
      navigateTo,
      handleGoogleSignIn,
      handleSignOut,
      updateBudgetFromBrlInput,
      runSixNumbersValidationCheck,
      verifyImportContractIdempotency,
      clearMessages: () => {
        setAuthErrorMessage(null);
        setOperationFeedback(null);
      },
    },
  };
}
