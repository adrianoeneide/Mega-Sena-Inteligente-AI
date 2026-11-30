/**
 * MÓDULO 1: CORE — Configuração Inicial e Constantes Imutáveis do Produto
 * MEGA SENA INTELIGENTE AI (Fases 1 a 3/10)
 *
 * Regras estritas:
 * - Valores monetários sempre em centavos (inteiros), proibindo ponto flutuante (Float/Double) para finanças.
 * - Preço da aposta simples obtido de fonte oficial e mantido como configuração atualizável (R$ 6,00 = 600 centavos).
 * - Orçamento por concurso separado de orçamento mensal (R$ 30,00 = 3000 centavos).
 */

export enum StrategyType {
  EQUILIBRADA = 'EQUILIBRADA',
  MISTA = 'MISTA',
  DIVERSIFICADA = 'DIVERSIFICADA',
}

export enum NumberCategory {
  QUENTE = 'QUENTE',
  INTERMEDIARIA = 'INTERMEDIARIA',
  FRIA = 'FRIA',
}

/**
 * Estados de validação exigidos na Seção 4 da Fase 3/10:
 * - PENDING_VALIDATION: registro recebido, aguardando validação.
 * - VALIDATED: dados aprovados pelas regras e verificações de consistência.
 * - REJECTED: dados inválidos ou incompatíveis com as regras oficiais.
 * - NEEDS_REVIEW: divergência que exige inspeção humana.
 * - SUPERSEDED: versão anterior substituída após correção comprovada da fonte oficial.
 */
export enum ValidationStatus {
  PENDING_VALIDATION = 'PENDING_VALIDATION',
  VALIDATED = 'VALIDATED',
  REJECTED = 'REJECTED',
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  SUPERSEDED = 'SUPERSEDED',
}

export enum AnalysisWindow {
  ALL_HISTORY = 'ALL_HISTORY',
  LAST_50 = 'LAST_50',
  LAST_100 = 'LAST_100',
  LAST_200 = 'LAST_200',
}

export enum HistoricalSyncState {
  AWAITING_OFFICIAL_IMPORT = 'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS',
  VALIDATING_SOURCE = 'VALIDANDO INTEGRIDADE DA FONTE OFICIAL',
  SYNCHRONIZED = 'HISTÓRICO OFICIAL VALIDADO',
  OUTDATED = 'DADOS DESATUALIZADOS',
  NEEDS_REVIEW = 'DIVERGÊNCIA AGUARDANDO REVISÃO',
  ERROR = 'FALHA NA VALIDAÇÃO DO HISTÓRICO',
}

export interface ExperimentalCompositionRule {
  readonly hotMin: number;
  readonly hotMax: number;
  readonly intermediateMin: number;
  readonly intermediateMax: number;
  readonly coldMin: number;
  readonly coldMax: number;
  readonly totalNumbersRequired: number;
}

export interface BetPricingReference {
  readonly unitBetPriceCents: number; // R$ 6,00 = 600 centavos
  readonly source: string;
  readonly sourceUrl: string;
  readonly referenceDate: string;
}

export interface ProductConfiguration {
  readonly appName: string;
  readonly platformTarget: 'Android (Kotlin + Jetpack Compose)';
  readonly currentPhase: string;
  readonly locale: 'pt-BR';
  readonly currencyCode: 'BRL';
  readonly initialBudgetPerContestCents: number; // R$ 30,00 = 3000 centavos por concurso
  readonly currentUnitBetPriceCents: number | null; // R$ 6,00 = 600 centavos (configurável)
  readonly officialBetPricingReference: BetPricingReference;
  readonly numbersPerGame: 6;
  readonly minValidNumber: 1;
  readonly maxValidNumber: 60;
  readonly totalPossibleCombinations: 50063860; // C(60, 6)
  readonly primaryStrategy: StrategyType;
  readonly experimentalComposition: ExperimentalCompositionRule;
}

export const INITIAL_PRODUCT_CONFIG: ProductConfiguration = Object.freeze({
  appName: 'MEGA SENA INTELIGENTE AI',
  platformTarget: 'Android (Kotlin + Jetpack Compose)',
  currentPhase: 'FASE 3/10 — Banco de Dados e Importação do Histórico Oficial',
  locale: 'pt-BR',
  currencyCode: 'BRL',
  initialBudgetPerContestCents: 3000, // Exatamente R$ 30,00 em centavos inteiros por concurso
  currentUnitBetPriceCents: 600, // Preço da aposta simples de 6 dezenas: R$ 6,00 (600 centavos)
  officialBetPricingReference: Object.freeze({
    unitBetPriceCents: 600,
    source: 'CAIXA ECONÔMICA FEDERAL — Tabela Oficial de Preços Mega-Sena (6 dezenas)',
    sourceUrl: 'https://loterias.caixa.gov.br/Paginas/Mega-Sena.aspx',
    referenceDate: '2026-10-31',
  }),
  numbersPerGame: 6,
  minValidNumber: 1,
  maxValidNumber: 60,
  totalPossibleCombinations: 50063860,
  primaryStrategy: StrategyType.MISTA,
  experimentalComposition: Object.freeze({
    hotMin: 2,
    hotMax: 3,
    intermediateMin: 1,
    intermediateMax: 2,
    coldMin: 1,
    coldMax: 2,
    totalNumbersRequired: 6,
  }),
});
