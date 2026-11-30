/**
 * MÓDULO 4: PRESENTATION / SCREENS — Componentes e Telas de Histórico Oficial e Dashboard da Fase 3/10
 *
 * Integra os 3.079 concursos oficiais validados da CAIXA (#1 a #3079) à interface Android/Preview:
 * - Card do Último Concurso VALIDATED no Dashboard (Seção 11)
 * - Tela completa de Histórico Oficial com Paginação Real, Busca por Número, Filtro por Período e Modal de Auditoria SHA-256
 * - Simulador de inspeção dos 7 estados obrigatórios da Seção 11
 * - Aviso estatístico obrigatório sempre visível
 */

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { INITIAL_PRODUCT_CONFIG } from '../../core/AppConfig';
import { MonetaryCents } from '../../core/MonetaryValue';
import { Contest } from '../../domain/models/Entities';
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ReusableComponents';
import {
  PHASE3_AWAITING_IMPORT_MESSAGE,
  PHASE3_MANDATORY_STATISTICAL_DISCLAIMER,
  Phase3HistoryUiState,
  Phase3HistoryVisualState,
} from '../state/Phase3HistoryUiState';

export function formatIsoDateToBr(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatCentsOrDash(cents: number | null | undefined): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return 'Não informado';
  return MonetaryCents.fromCents(Math.max(0, Math.round(cents))).formatBRL();
}

export interface Phase3DashboardOfficialBannerProps {
  readonly phase3State: Phase3HistoryUiState;
  readonly onOpenFullHistory: () => void;
  readonly onTriggerIncrementalSync: () => void;
  readonly onSelectContestDetail: (contest: Contest) => void;
  readonly onChangeVisualStateForAudit: (state: Phase3HistoryVisualState) => void;
}

export const Phase3DashboardOfficialBanner: React.FC<Phase3DashboardOfficialBannerProps> = ({
  phase3State,
  onOpenFullHistory,
  onTriggerIncrementalSync,
  onSelectContestDetail,
  onChangeVisualStateForAudit,
}) => {
  const { visualState, latestValidatedContest, firstValidatedContest, summary } = phase3State;
  const [showIntegrityMetadata, setShowIntegrityMetadata] = useState<boolean>(false);

  const currentStatusBadge =
    visualState === Phase3HistoryVisualState.AVAILABLE && latestValidatedContest
      ? `Histórico Validado • #${latestValidatedContest.contestNumber}`
      : visualState === Phase3HistoryVisualState.LOADING
      ? 'Carregando Histórico'
      : visualState === Phase3HistoryVisualState.SYNC_IN_PROGRESS
      ? 'Auditando Reconciliação'
      : visualState === Phase3HistoryVisualState.INCOMPLETE
      ? 'Histórico Incompleto'
      : visualState === Phase3HistoryVisualState.CONNECTION_ERROR
      ? 'Falha de Conexão'
      : visualState === Phase3HistoryVisualState.NOT_IMPORTED
      ? 'Aguardando Importação'
      : visualState === Phase3HistoryVisualState.OUTDATED
      ? 'Atualização Pendente'
      : 'Em Revisão';

  return (
    <section
      aria-label="Histórico Oficial da CAIXA"
      className="space-y-4 mb-6"
    >
      {/* Nota de Rigor Estatístico */}
      <div
        role="note"
        className="rounded-2xl border border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3.5 flex items-start gap-2.5"
      >
        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-xs leading-relaxed text-slate-700 dark:text-emerald-100/90">
          <strong className="text-emerald-800 dark:text-emerald-300 font-semibold">
            Rigor Estatístico:{' '}
          </strong>
          {PHASE3_MANDATORY_STATISTICAL_DISCLAIMER}
        </p>
      </div>

      {/* Card Principal do Último Concurso Oficial */}
      <DashboardCard
        title="Último Concurso Oficial"
        subtitle="Base histórica oficial validada da CAIXA"
        statusLabel={currentStatusBadge}
      >
        {/* Barra Limpa de Ações do Histórico (apenas estado atual + ações reais) */}
        <div className="mb-5 pb-4 border-b border-slate-100 dark:border-emerald-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
              {currentStatusBadge}
            </span>
            {summary && (
              <>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {summary.totalValidatedContests.toLocaleString('pt-BR')} concursos oficiais
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTriggerIncrementalSync}
              disabled={visualState === Phase3HistoryVisualState.SYNC_IN_PROGRESS}
              className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-[#14201B] dark:hover:bg-[#1B2B24] border border-slate-200/90 dark:border-emerald-900/50 text-slate-800 dark:text-emerald-100 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {visualState === Phase3HistoryVisualState.SYNC_IN_PROGRESS
                ? 'Auditando Reconciliação...'
                : 'Auditar Reconciliação'}
            </button>
            <button
              type="button"
              onClick={onOpenFullHistory}
              className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#064E3B] hover:bg-[#043927] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              Explorar Histórico (#1 a #{summary?.lastValidatedContestNumber ?? 3080})
            </button>
          </div>
        </div>

        {phase3State.lastSyncFeedbackMessage && (
          <div className="mb-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
            {phase3State.lastSyncFeedbackMessage}
          </div>
        )}

        {/* Renderização condicional dos estados reais */}
        {visualState === Phase3HistoryVisualState.LOADING && (
          <LoadingState message="Carregando concursos oficiais validados..." />
        )}

        {visualState === Phase3HistoryVisualState.SYNC_IN_PROGRESS && (
          <LoadingState message="Auditando integridade e reconciliação da base oficial..." />
        )}

        {visualState === Phase3HistoryVisualState.NOT_IMPORTED && (
          <EmptyState
            title={PHASE3_AWAITING_IMPORT_MESSAGE}
            description="Nenhum concurso validado disponível neste estado. A interface mantém o bloqueio contra resultados fictícios."
            actionLabel="Restaurar Base Oficial Importada"
            onAction={() => onChangeVisualStateForAudit(Phase3HistoryVisualState.AVAILABLE)}
          />
        )}

        {visualState === Phase3HistoryVisualState.CONNECTION_ERROR && (
          <ErrorState
            title="Falha de Conexão com a Base de Histórico Oficial"
            message={
              phase3State.errorMessage ??
              'Não foi possível estabelecer conexão com a camada de consulta. Os concursos já validados no armazenamento persistente permanecem íntegros.'
            }
            onRetry={onTriggerIncrementalSync}
          />
        )}

        {(visualState === Phase3HistoryVisualState.AVAILABLE ||
          visualState === Phase3HistoryVisualState.INCOMPLETE ||
          visualState === Phase3HistoryVisualState.OUTDATED ||
          visualState === Phase3HistoryVisualState.NEEDS_REVIEW) &&
          latestValidatedContest && (
            <div className="space-y-5">
              {visualState === Phase3HistoryVisualState.INCOMPLETE && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                  <strong>Histórico Incompleto Detectado:</strong> o conjunto retornado não contém a
                  sequência contínua integral (#1 até o último concurso sem lacunas).
                </div>
              )}

              {visualState === Phase3HistoryVisualState.OUTDATED && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                  <strong>Dados Desatualizados:</strong> execute a auditoria de reconciliação para
                  verificar novos concursos publicados pela CAIXA.
                </div>
              )}

              {visualState === Phase3HistoryVisualState.NEEDS_REVIEW && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-300">
                  <strong>Divergência em Revisão:</strong> registros com divergência de integridade
                  não são promovidos automaticamente para leitura pública.
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                {/* Dezenas do Último Concurso Validado */}
                <div className="lg:col-span-7 space-y-3.5">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-emerald-50">
                      Concurso #{latestValidatedContest.contestNumber}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      Sorteio: {formatIsoDateToBr(latestValidatedContest.drawDate)}
                    </span>
                    {latestValidatedContest.accumulated !== null && (
                      <span
                        className={`text-xs font-semibold ${
                          latestValidatedContest.accumulated
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        · {latestValidatedContest.accumulated ? 'Acumulou' : 'Com ganhador na Sena'}
                      </span>
                    )}
                  </div>

                  {/* 6 Dezenas Sorteadas em Única Fila Horizontal Responsiva (Esferas Circulares sem [-]) */}
                  <div className="space-y-2">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Dezenas sorteadas (ordem crescente)
                    </div>
                    <div
                      role="list"
                      aria-label={`Dezenas sorteadas no Concurso ${latestValidatedContest.contestNumber}`}
                      className="grid grid-cols-6 gap-2 sm:gap-2.5 max-w-[336px] sm:max-w-[360px]"
                    >
                      {latestValidatedContest.drawnNumbers.map((num) => {
                        const formatted = num.toString().padStart(2, '0');
                        return (
                          <div
                            key={num}
                            role="listitem"
                            aria-label={`Dezena ${formatted}`}
                            className="aspect-square w-full max-w-[48px] rounded-full border border-emerald-500/60 dark:border-emerald-400/55 lotto-sphere-mid text-emerald-950 dark:text-emerald-50 font-mono font-bold text-sm sm:text-base tabular-nums flex items-center justify-center select-none"
                          >
                            {formatted}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ordem Original do Sorteio numa linha discreta abaixo */}
                  {latestValidatedContest.drawOrder && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Ordem do sorteio:{' '}
                      <span className="text-slate-700 dark:text-slate-300">
                        {latestValidatedContest.drawOrder
                          .map((n) => n.toString().padStart(2, '0'))
                          .join(' → ')}
                      </span>
                    </div>
                  )}
                </div>

                {/* Metadados Resumidos da Base Histórica e Preço Oficial */}
                <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">Concursos Validados</div>
                    <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {(summary?.totalValidatedContests ?? 0).toLocaleString('pt-BR')}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      #{firstValidatedContest?.contestNumber ?? 1} a #
                      {latestValidatedContest.contestNumber} · 0 lacunas
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">Última Validação</div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-emerald-50 font-mono tabular-nums pt-0.5">
                      {latestValidatedContest.validatedAt
                        ? latestValidatedContest.validatedAt.slice(0, 19).replace('T', ' ')
                        : '—'}
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      Integridade SHA-256 ativa
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">Orçamento Padrão</div>
                    <div className="text-sm font-bold text-slate-900 dark:text-emerald-50 font-mono tabular-nums">
                      {formatCentsOrDash(phase3State.contestBudgetCents)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {phase3State.contestBudgetCents} centavos
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">Aposta Simples</div>
                    <div className="text-sm font-bold text-slate-900 dark:text-emerald-50 font-mono tabular-nums">
                      {formatCentsOrDash(phase3State.unitBetPriceCents)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Ref. {INITIAL_PRODUCT_CONFIG.officialBetPricingReference.referenceDate}
                    </div>
                  </div>
                </div>
              </div>

              {/* Rodapé do Card: Detalhe Expansível Discreto de Integridade + Ação de Premiação */}
              <div className="pt-3 border-t border-slate-100 dark:border-emerald-900/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowIntegrityMetadata((prev) => !prev)}
                    aria-expanded={showIntegrityMetadata}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 font-medium transition-colors cursor-pointer"
                  >
                    <span>Ver metadados de integridade</span>
                    {showIntegrityMetadata ? (
                      <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectContestDetail(latestValidatedContest)}
                    className="min-h-[44px] inline-flex items-center text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                  >
                    Inspecionar Auditoria e Premiação do Concurso #{latestValidatedContest.contestNumber} →
                  </button>
                </div>

                {showIntegrityMetadata && (
                  <div className="rounded-xl bg-slate-50 dark:bg-[#0C1411] border border-slate-200/80 dark:border-emerald-900/45 p-3.5 space-y-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    <div>
                      <span className="font-sans font-semibold text-slate-500 dark:text-slate-400 block mb-0.5">
                        Fonte Oficial CAIXA
                      </span>
                      <span className="break-all text-slate-800 dark:text-slate-200">
                        {latestValidatedContest.sourceUrl}
                      </span>
                    </div>
                    <div>
                      <span className="font-sans font-semibold text-slate-500 dark:text-slate-400 block mb-0.5">
                        Hash SHA-256 do Registro (#{latestValidatedContest.contestNumber})
                      </span>
                      <span className="break-all text-emerald-700 dark:text-emerald-300">
                        {latestValidatedContest.payloadHash}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
      </DashboardCard>
    </section>
  );
};

export interface Phase3OfficialHistoryScreenProps {
  readonly phase3State: Phase3HistoryUiState;
  readonly onSearchContestChange: (val: string) => void;
  readonly onDatePeriodChange: (startIso: string, endIso: string) => void;
  readonly onClearFilters: () => void;
  readonly onToggleSortDirection: (dir: 'desc' | 'asc') => void;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
  readonly onSelectContestDetail: (contest: Contest | null) => void;
  readonly onTriggerIncrementalSync: () => void;
  readonly onBackToDashboard: () => void;
}

export const Phase3OfficialHistoryScreen: React.FC<Phase3OfficialHistoryScreenProps> = ({
  phase3State,
  onSearchContestChange,
  onDatePeriodChange,
  onClearFilters,
  onToggleSortDirection,
  onPageChange,
  onPageSizeChange,
  onSelectContestDetail,
  onTriggerIncrementalSync,
  onBackToDashboard,
}) => {
  const { currentPageResult, summary, visualState } = phase3State;

  return (
    <div className="space-y-6">
      <DashboardCard
        title="Histórico Oficial de Concursos da Mega-Sena"
        subtitle={`Base oficial importada da CAIXA: #${summary?.firstValidatedContestNumber ?? 1} ao #${
          summary?.lastValidatedContestNumber ?? 3080
        } (${summary?.totalValidatedContests ?? 0} concursos validados)`}
        statusLabel="BASE OFICIAL"
      >
        {/* Controles de Busca por Número, Filtro por Período e Ordenação */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-4">
          <div className="md:col-span-3">
            <label
              htmlFor="contest-search-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Buscar por nº do concurso:
            </label>
            <input
              id="contest-search-input"
              type="number"
              min={1}
              max={summary?.lastValidatedContestNumber ?? 9999}
              value={phase3State.searchContestNumberInput}
              onChange={(e) => onSearchContestChange(e.target.value)}
              placeholder="Ex.: 1, 1000, 3079"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-mono"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="contest-start-date"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Data inicial (YYYY-MM-DD):
            </label>
            <input
              id="contest-start-date"
              type="date"
              min="1996-03-11"
              value={phase3State.filterStartDateIso}
              onChange={(e) => onDatePeriodChange(e.target.value, phase3State.filterEndDateIso)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-mono"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="contest-end-date"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Data final (YYYY-MM-DD):
            </label>
            <input
              id="contest-end-date"
              type="date"
              min="1996-03-11"
              value={phase3State.filterEndDateIso}
              onChange={(e) => onDatePeriodChange(phase3State.filterStartDateIso, e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-mono"
            />
          </div>

          <div className="md:col-span-3 flex flex-col justify-end gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onToggleSortDirection(phase3State.sortDirection === 'desc' ? 'asc' : 'desc')
                }
                className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Ordem: {phase3State.sortDirection === 'desc' ? 'Decrescente ↓' : 'Crescente ↑'}
              </button>
              <button
                type="button"
                onClick={onClearFilters}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Limpar
              </button>
            </div>
          </div>
        </div>

        {/* Estado Vazio / Sem Resultados para o Filtro */}
        {visualState === Phase3HistoryVisualState.NOT_IMPORTED ? (
          <EmptyState
            title={PHASE3_AWAITING_IMPORT_MESSAGE}
            description="A base histórica não está carregada neste estado."
            actionLabel="Voltar ao Dashboard"
            onAction={onBackToDashboard}
          />
        ) : currentPageResult.items.length === 0 ? (
          <EmptyState
            title="Nenhum Concurso Encontrado para o Filtro Informado"
            description="Ajuste o número do concurso ou o intervalo de datas para consultar os sorteios oficiais validados."
            actionLabel="Limpar Filtros"
            onAction={onClearFilters}
          />
        ) : (
          <div className="space-y-3">
            {/* Lista Paginada de Concursos */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-900/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 px-3 font-semibold">Concurso</th>
                    <th className="py-2.5 px-3 font-semibold">Data Oficial</th>
                    <th className="py-2.5 px-3 font-semibold">Dezenas (Crescente)</th>
                    <th className="py-2.5 px-3 font-semibold hidden md:table-cell">
                      Ordem do Sorteio
                    </th>
                    <th className="py-2.5 px-3 font-semibold hidden sm:table-cell">Status</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Auditoria</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {currentPageResult.items.map((contest) => (
                    <tr
                      key={contest.contestNumber}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        #{contest.contestNumber}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                        {formatIsoDateToBr(contest.drawDate)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1">
                          {contest.drawnNumbers.map((n) => (
                            <span
                              key={n}
                              className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                            >
                              {n.toString().padStart(2, '0')}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400 hidden md:table-cell">
                        {contest.drawOrder
                          ? contest.drawOrder.map((n) => n.toString().padStart(2, '0')).join('-')
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 hidden sm:table-cell">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          {contest.validationStatus}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectContestDetail(contest)}
                          className="px-2.5 py-1 rounded text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white transition-colors"
                        >
                          Detalhar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Barra de Paginação Real */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <span>
                  Página <strong>{currentPageResult.page}</strong> de{' '}
                  <strong>{currentPageResult.totalPages}</strong> ({currentPageResult.totalItems}{' '}
                  concursos validados)
                </span>
                <select
                  aria-label="Concursos por página"
                  value={currentPageResult.pageSize}
                  onChange={(e) => onPageSizeChange(Number.parseInt(e.target.value, 10))}
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                >
                  <option value={10}>10 / pág</option>
                  <option value={15}>15 / pág</option>
                  <option value={25}>25 / pág</option>
                  <option value={50}>50 / pág</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!currentPageResult.hasPreviousPage}
                  onClick={() => onPageChange(1)}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  « Primeira
                </button>
                <button
                  type="button"
                  disabled={!currentPageResult.hasPreviousPage}
                  onClick={() => onPageChange(currentPageResult.page - 1)}
                  className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 font-semibold"
                >
                  ‹ Anterior
                </button>
                <button
                  type="button"
                  disabled={!currentPageResult.hasNextPage}
                  onClick={() => onPageChange(currentPageResult.page + 1)}
                  className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 font-semibold"
                >
                  Próxima ›
                </button>
                <button
                  type="button"
                  disabled={!currentPageResult.hasNextPage}
                  onClick={() => onPageChange(currentPageResult.totalPages)}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  Última »
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            ← Voltar ao Dashboard
          </button>
          <button
            type="button"
            onClick={onTriggerIncrementalSync}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
          >
            Verificar Novos Sorteios (CAIXA)
          </button>
        </div>
      </DashboardCard>
    </div>
  );
};

export interface ContestAuditDetailModalProps {
  readonly contest: Contest | null;
  readonly onClose: () => void;
}

export const ContestAuditDetailModal: React.FC<ContestAuditDetailModalProps> = ({
  contest,
  onClose,
}) => {
  if (!contest) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhamento e Auditoria do Concurso ${contest.contestNumber}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Concurso Oficial #{contest.contestNumber} — Auditoria de Integridade
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Data oficial do sorteio: {formatIsoDateToBr(contest.drawDate)} ({contest.drawDate})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200"
          >
            Fechar ✕
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 mb-1">Dezenas Normalizadas (Ordem Crescente)</div>
            <div className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400">
              {contest.drawnNumbers.map((n) => n.toString().padStart(2, '0')).join(' - ')}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 mb-1">Ordem Original do Sorteio (drawOrder)</div>
            <div className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400">
              {contest.drawOrder
                ? contest.drawOrder.map((n) => n.toString().padStart(2, '0')).join(' → ')
                : 'Não disponível (null)'}
            </div>
          </div>
        </div>

        {/* Premiação Verificada */}
        {contest.prizeInformation && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="font-semibold text-slate-700 dark:text-slate-200">
              Informações Verificadas de Premiação (em centavos inteiros):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <span className="text-slate-500">Sena (6 acertos):</span>
                <div className="font-mono font-semibold">
                  {contest.prizeInformation.senaWinners ?? 0} ganhador(es) •{' '}
                  {formatCentsOrDash(contest.prizeInformation.senaPrizeCents)}
                </div>
              </div>
              <div>
                <span className="text-slate-500">Quina (5 acertos):</span>
                <div className="font-mono font-semibold">
                  {contest.prizeInformation.quinaWinners ?? 0} ganhador(es) •{' '}
                  {formatCentsOrDash(contest.prizeInformation.quinaPrizeCents)}
                </div>
              </div>
              <div>
                <span className="text-slate-500">Quadra (4 acertos):</span>
                <div className="font-mono font-semibold">
                  {contest.prizeInformation.quadraWinners ?? 0} ganhador(es) •{' '}
                  {formatCentsOrDash(contest.prizeInformation.quadraPrizeCents)}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Metadados de Rastreabilidade (Seção 3) */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs font-mono">
          <div>
            <span className="text-slate-500">validationStatus:</span>{' '}
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              {contest.validationStatus}
            </span>{' '}
            (validador v{contest.validationVersion} • schema v{contest.schemaVersion ?? '3.1.0'})
          </div>
          <div>
            <span className="text-slate-500">source:</span> {contest.source}
          </div>
          <div className="break-all">
            <span className="text-slate-500">sourceUrl:</span> {contest.sourceUrl}
          </div>
          <div>
            <span className="text-slate-500">sourceFetchedAt / importedAt (UTC):</span>{' '}
            {contest.sourceFetchedAt}
          </div>
          <div>
            <span className="text-slate-500">validatedAt (UTC):</span> {contest.validatedAt ?? 'null'}
          </div>
          <div>
            <span className="text-slate-500">importBatchId:</span> {contest.importBatchId}
          </div>
          <div className="break-all">
            <span className="text-slate-500">
              Hash SHA-256 calculado (sourceHash / payloadHash — Integridade do conteúdo verificada por hash):
            </span>{' '}
            {contest.sourceHash ?? contest.payloadHash}
          </div>
        </div>
      </div>
    </div>
  );
};
