/**
 * MÓDULO 5: PRESENTATION / SCREENS — Telas do Motor de Inteligência Artificial Explicativa (Seção 12 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Telas Implementadas:
 * 1. AiAssistantScreen (Chat de Consultoria Dedicada em Português do Brasil + Gestão de Conversas)
 * 2. AiNumberExplanationScreen (Explicação de Dezena 01 a 60)
 * 3. AiGameExplanationScreen (Explicação de Jogo de 6 Dezenas e Critérios Atendidos)
 * 4. AiStrategyComparisonScreen (Comparação EQUILIBRADA vs MISTA vs DIVERSIFICADA)
 * 5. AiPortfolioExplanationScreen (Análise da Carteira "Meus Jogos" e Cobertura Combinatória)
 * 6. AiReportScreen (Relatório Explicativo Completo e Auditável)
 *
 * Distinção Visual Obrigatória (Seção 12):
 * - Dados Oficiais (Fase 3)
 * - Estatísticas Calculadas (Fase 4 / Fase 5)
 * - Interpretações da IA (Fase 6)
 * - Limitações e Incertezas (Rigor Científico)
 */

import React, { useCallback, useEffect, useState } from 'react';
import { StrategyType } from '../../core/AppConfig';
import {
  AiChatResponse,
  AiConversationThread,
  AiHealthStatusResponse,
  AiReportResponse,
  AiTraceabilityMetadata,
  GameExplanationResponse,
  NumberExplanationResponse,
  PortfolioExplanationResponse,
  StrategyComparisonExplanationResponse,
  StructuredExplanationSections,
} from '../../domain/ai/ExplainableAiModels';
import { fetchWithCombinatorialAuth } from '../../security/AuthenticatedSessionClient';

export type Phase6SubView =
  | 'ASSISTANT_CHAT'
  | 'NUMBER_EXPLAIN'
  | 'GAME_EXPLAIN'
  | 'STRATEGY_COMPARE'
  | 'PORTFOLIO_EXPLAIN'
  | 'FULL_REPORT';

function FourBlockScientificDistinctionPanel({
  sections,
  traceability,
}: {
  readonly sections: StructuredExplanationSections;
  readonly traceability: AiTraceabilityMetadata;
}) {
  return (
    <div className="space-y-4 mt-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* 1. Dados Oficiais */}
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              1. Dados Oficiais (Fase 3)
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200">
              CAIXA VALIDATED
            </span>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            {sections.officialFacts.map((fact, idx) => (
              <li key={idx} className="leading-relaxed">
                • {fact}
              </li>
            ))}
          </ul>
        </div>

        {/* 2. Estatísticas Calculadas */}
        <div className="rounded-xl border border-sky-200 dark:border-sky-900/70 bg-sky-50/60 dark:bg-sky-950/25 p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-sky-800 dark:text-sky-300">
              2. Estatísticas Calculadas (Fases 4 e 5)
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200">
              v{traceability.statisticalEngineVersion} / v{traceability.combinatorialEngineVersion}
            </span>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            {sections.calculatedStatistics.map((stat, idx) => (
              <li key={idx} className="leading-relaxed">
                • {stat}
              </li>
            ))}
          </ul>
        </div>

        {/* 3. Interpretações da IA */}
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/60 dark:bg-indigo-950/25 p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
              3. Interpretações da IA (Fase 6)
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200">
              {traceability.externalProviderConnected ? 'LLM + GUARD' : 'MODO FUNDAMENTADO'}
            </span>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            {sections.aiInterpretation.map((interp, idx) => (
              <li key={idx} className="leading-relaxed">
                • {interp}
              </li>
            ))}
          </ul>
        </div>

        {/* 4. Limitações e Incertezas */}
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/60 dark:bg-amber-950/25 p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              4. Limitações e Incertezas (P = 1 / 50.063.860)
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200">
              RIGOR CIENTÍFICO
            </span>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            {sections.limitationsAndUncertainties.map((lim, idx) => (
              <li key={idx} className="leading-relaxed">
                • {lim}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Rodapé de Rastreabilidade Auditável (Seção 13) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
        <div className="font-semibold text-slate-800 dark:text-slate-200">
          Rastreabilidade Auditável (Seção 13):
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px]">
          <span>Snapshot: {traceability.snapshotId}</span>
          <span>SHA-256: {traceability.inputHistoryHash.slice(0, 20)}...</span>
          <span>Concurso Alvo: #{traceability.contestNumber}</span>
          <span>Provedor: {traceability.providerId}</span>
          <span>Modelo: {traceability.modelId}</span>
          <span>Status: {traceability.requestStatus}</span>
          <span>UTC: {traceability.generatedAtUtc}</span>
        </div>
        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 pt-1">
          {traceability.providerDisclosure}
        </div>
      </div>
    </div>
  );
}

/**
 * 1. AiAssistantScreen — Chat e Consultoria de IA Dedicada (Seção 7)
 */
export function AiAssistantScreen({ userId }: { readonly userId: string }) {
  const [messageInput, setMessageInput] = useState<string>('');
  const [currentChat, setCurrentChat] = useState<AiChatResponse | null>(null);
  const [activeThread, setActiveThread] = useState<AiConversationThread | null>(null);
  const [conversations, setConversations] = useState<
    ReadonlyArray<{
      readonly conversationId: string;
      readonly title: string;
      readonly updatedAtUtc: string;
      readonly messagesCount: number;
    }>
  >([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetchWithCombinatorialAuth('/api/ai/conversations', {
        expectedUserId: userId,
      });
      if (!res.ok) return;
      const data = await res.json();
      setConversations(data.items ?? []);
    } catch {
      // ignore
    }
  }, [userId]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const handleSendQuestion = async (presetText?: string) => {
    const textToSend = (presetText ?? messageInput).trim();
    if (textToSend.length < 2) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithCombinatorialAuth('/api/ai/chat', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: textToSend,
          conversationId: activeThread?.conversationId,
          allowPrivatePortfolioContext: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const chatResp = data as AiChatResponse;
      setCurrentChat(chatResp);
      setMessageInput('');

      // Carrega a conversa completa atualizada
      const convRes = await fetchWithCombinatorialAuth(
        `/api/ai/conversations/${chatResp.conversationId}`,
        {
          expectedUserId: userId,
        }
      );
      if (convRes.ok) {
        const threadData = (await convRes.json()) as AiConversationThread;
        setActiveThread(threadData);
      }
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar assistente de IA.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenConversation = async (convId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithCombinatorialAuth(`/api/ai/conversations/${convId}`, {
        expectedUserId: userId,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setActiveThread(data as AiConversationThread);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao abrir conversa.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      const res = await fetchWithCombinatorialAuth(`/api/ai/conversations/${convId}`, {
        expectedUserId: userId,
        method: 'DELETE',
      });
      if (res.ok) {
        if (activeThread?.conversationId === convId) {
          setActiveThread(null);
          setCurrentChat(null);
        }
        await loadConversations();
      }
    } catch {
      // ignore
    }
  };

  const quickQuestions = [
    'Por que a dezena 10 é classificada como quente?',
    'Por que a dezena 26 está entre as frias?',
    'Compare as estratégias EQUILIBRADA, MISTA e DIVERSIFICADA.',
    'Qual é a cobertura e o saldo disponível da minha carteira?',
    'O que significa a probabilidade de 1 em 50.063.860?',
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-[#111A15] p-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
          Consultoria e Chat de IA Explicativa (Português do Brasil)
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          Faça perguntas sobre dezenas (01 a 60), concursos oficiais, estratégias combinatórias ou sua carteira. O motor separa fatos históricos, estatísticas calculadas, interpretações e limitações probabilísticas.
        </p>

        {/* Sugestões Rápidas (Seção 7) */}
        <div className="flex flex-wrap gap-1.5 mt-3">
          {quickQuestions.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading}
              onClick={() => void handleSendQuestion(q)}
              className="text-[11px] px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Caixa de Pergunta */}
        <div className="mt-3 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            placeholder="Ex.: Explique a dezena 05 e compare com a média esperada..."
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={loading || messageInput.trim().length < 2}
            onClick={() => void handleSendQuestion()}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            {loading ? 'Analisando...' : 'Perguntar à IA'}
          </button>
          {activeThread && (
            <button
              type="button"
              onClick={() => {
                setActiveThread(null);
                setCurrentChat(null);
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300"
            >
              Nova Conversa
            </button>
          )}
        </div>

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 p-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Resposta Estruturada mais recente */}
      {currentChat && (
        <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
              Intenção Identificada: {currentChat.detectedIntent}
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              Conversa: {currentChat.conversationId}
            </span>
          </div>
          <FourBlockScientificDistinctionPanel
            sections={currentChat.structuredSections}
            traceability={currentChat.traceability}
          />
        </div>
      )}

      {/* Histórico da Conversa Ativa e Lista de Conversas Salvas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A15] p-3.5">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
            Minhas Conversas ({conversations.length})
          </div>
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500">
              Nenhuma conversa registrada para o seu usuário.
            </p>
          ) : (
            <ul className="space-y-2">
              {conversations.map((c) => (
                <li
                  key={c.conversationId}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenConversation(c.conversationId)}
                    className="text-left flex-1 min-w-0"
                  >
                    <div className="text-xs font-semibold truncate text-slate-800 dark:text-slate-200">
                      {c.title}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {c.messagesCount} msg(s) · {c.updatedAtUtc.slice(0, 19).replace('T', ' ')}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteConversation(c.conversationId)}
                    className="text-[10px] px-2 py-1 rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100"
                  >
                    Excluir
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A15] p-3.5">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
            Histórico de Mensagens da Conversa Selecionada
          </div>
          {!activeThread ? (
            <p className="text-xs text-slate-500">
              Envie uma pergunta ou selecione uma conversa ao lado para visualizar o histórico completo.
            </p>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              {activeThread.messages.map((m) => (
                <div
                  key={m.messageId}
                  className={`p-3 rounded-lg text-xs whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-slate-900 dark:text-emerald-100'
                      : 'bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="font-bold text-[10px] uppercase tracking-wider mb-1 text-slate-500">
                    {m.role === 'user' ? 'Você' : 'Motor IA Explicativa (Fase 6)'} ·{' '}
                    {m.createdAtUtc.slice(11, 19)} UTC
                  </div>
                  {m.content}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 2. AiNumberExplanationScreen — Explicação de Dezena (01 a 60) (Seção 6.1)
 */
export function AiNumberExplanationScreen({ userId }: { readonly userId: string }) {
  const [selectedNumber, setSelectedNumber] = useState<number>(10);
  const [explanation, setExplanation] = useState<NumberExplanationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchNumberExplanation = useCallback(
    async (num: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchWithCombinatorialAuth('/api/ai/explain/number', {
          expectedUserId: userId,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ number: num }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setExplanation(data as NumberExplanationResponse);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao explicar dezena.');
      } finally {
        setLoading(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    void fetchNumberExplanation(selectedNumber);
  }, [fetchNumberExplanation, selectedNumber]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4">
        <div className="text-sm font-bold text-slate-900 dark:text-emerald-100 mb-2">
          Selecione uma Dezena (01 a 60) para Explicação Auditável (Seção 6.1)
        </div>
        <div className="grid grid-cols-10 sm:grid-cols-15 gap-1.5">
          {Array.from({ length: 60 }, (_, idx) => idx + 1).map((num) => {
            const active = num === selectedNumber;
            return (
              <button
                key={num}
                type="button"
                onClick={() => setSelectedNumber(num)}
                className={`py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-emerald-100 dark:hover:bg-emerald-950'
                }`}
              >
                {String(num).padStart(2, '0')}
              </button>
            );
          })}
        </div>
      </div>

      {loading && (
        <div className="text-xs text-slate-500 p-4">Carregando explicação da dezena...</div>
      )}
      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {explanation && (
        <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4">
          <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
            {explanation.summaryTitle}
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Categoria / Ranking</div>
              <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                {explanation.numberFactSheet.category} (#{explanation.numberFactSheet.rankPosition}/60)
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Frequência Total vs Esperada</div>
              <div className="text-xs font-bold">
                {explanation.numberFactSheet.frequencyAll} vs{' '}
                {explanation.numberFactSheet.expectedAll.toFixed(1)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Score Composto (S_i)</div>
              <div className="text-xs font-mono font-bold">
                {explanation.numberFactSheet.compositeScore.toFixed(6)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Atraso Atual / Máx</div>
              <div className="text-xs font-bold">
                {explanation.numberFactSheet.currentDelayContests} /{' '}
                {explanation.numberFactSheet.maxHistoricalGapContests} conc.
              </div>
            </div>
          </div>

          <FourBlockScientificDistinctionPanel
            sections={explanation.structuredSections}
            traceability={explanation.traceability}
          />
        </div>
      )}
    </div>
  );
}

/**
 * 3. AiGameExplanationScreen — Explicação de Jogo (Seção 6.2)
 */
export function AiGameExplanationScreen({ userId }: { readonly userId: string }) {
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([4, 10, 23, 33, 42, 53]);
  const [strategy, setStrategy] = useState<StrategyType>(StrategyType.EQUILIBRADA);
  const [explanation, setExplanation] = useState<GameExplanationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const toggleNumber = (num: number) => {
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) {
        return prev.filter((n) => n !== num);
      }
      if (prev.length >= 6) return prev;
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleExplainGame = useCallback(async () => {
    if (selectedNumbers.length !== 6) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithCombinatorialAuth('/api/ai/explain/game', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          numbers: selectedNumbers,
          strategy,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setExplanation(data as GameExplanationResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao explicar jogo.');
    } finally {
      setLoading(false);
    }
  }, [selectedNumbers, strategy, userId]);

  useEffect(() => {
    if (selectedNumbers.length === 6) {
      void handleExplainGame();
    }
  }, [handleExplainGame, selectedNumbers.length]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
              Explicador Estrutural de Jogo de 6 Dezenas (Seção 6.2)
            </h4>
            <p className="text-xs text-slate-500">
              Selecione exatamente 6 dezenas ({selectedNumbers.length}/6 selecionadas) e a estratégia de referência.
            </p>
          </div>
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value as StrategyType)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
          >
            <option value={StrategyType.EQUILIBRADA}>EQUILIBRADA (2Q+2I+2F)</option>
            <option value={StrategyType.MISTA}>MISTA (3Q+2I+1F)</option>
            <option value={StrategyType.DIVERSIFICADA}>DIVERSIFICADA</option>
          </select>
        </div>

        <div className="grid grid-cols-10 sm:grid-cols-15 gap-1.5">
          {Array.from({ length: 60 }, (_, i) => i + 1).map((num) => {
            const isSelected = selectedNumbers.includes(num);
            return (
              <button
                key={num}
                type="button"
                onClick={() => toggleNumber(num)}
                className={`py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                  isSelected
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                {String(num).padStart(2, '0')}
              </button>
            );
          })}
        </div>
      </div>

      {loading && <div className="text-xs text-slate-500 p-3">Analisando estrutura do jogo...</div>}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-300 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {explanation && (
        <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 space-y-3">
          <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
            {explanation.summaryTitle}
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {explanation.gameFactSheet.criteriaEvaluations.map((c) => (
              <div
                key={c.criterionKey}
                className={`p-3 rounded-lg border text-xs ${
                  c.met
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                    : 'border-amber-300 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20'
                }`}
              >
                <div className="flex items-center justify-between font-bold mb-1">
                  <span>{c.criterionLabel}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                      c.met
                        ? 'bg-emerald-200 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-200'
                        : 'bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    {c.met ? 'ATENDIDO' : 'DIVERGENTE'}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  Observado: {c.observedValue}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">{c.explanation}</div>
              </div>
            ))}
          </div>

          <FourBlockScientificDistinctionPanel
            sections={explanation.structuredSections}
            traceability={explanation.traceability}
          />
        </div>
      )}
    </div>
  );
}

/**
 * 4. AiStrategyComparisonScreen — Comparação entre Estratégias (Seção 6.3)
 */
export function AiStrategyComparisonScreen({ userId }: { readonly userId: string }) {
  const [gamesCount, setGamesCount] = useState<number>(5);
  const [comparison, setComparison] = useState<StrategyComparisonExplanationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadComparison = useCallback(
    async (count: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchWithCombinatorialAuth('/api/ai/explain/strategy', {
          expectedUserId: userId,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ gamesCountPerStrategy: count }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setComparison(data as StrategyComparisonExplanationResponse);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao comparar estratégias.');
      } finally {
        setLoading(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    void loadComparison(gamesCount);
  }, [gamesCount, loadComparison]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
            Comparação Auditável entre Estratégias: EQUILIBRADA vs MISTA vs DIVERSIFICADA (Seção 6.3)
          </h4>
          <p className="text-xs text-slate-500">
            Avalia cobertura separada de dezenas (60), pares (1.770), trincas (34.220) e interseções I(A,B).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold">Jogos por lote:</label>
          <select
            value={gamesCount}
            onChange={(e) => setGamesCount(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
          >
            {[3, 5, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n} jogos (R$ {((n * 600) / 100).toFixed(2).replace('.', ',')})
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && <div className="text-xs text-slate-500 p-3">Comparando estratégias...</div>}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-300 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {comparison && (
        <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {comparison.strategiesCompared.map((s) => (
              <div
                key={s.strategy}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2 text-xs"
              >
                <div className="font-bold text-emerald-700 dark:text-emerald-400">{s.title}</div>
                <div className="font-mono text-[11px]">
                  Alvo: {s.categoryComposition.hotCount}Q / {s.categoryComposition.intermediateCount}I /{' '}
                  {s.categoryComposition.coldCount}F
                </div>
                <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                  <div>
                    • Dezenas distintas: <strong>{s.distinctNumbersCount}/60</strong> (
                    {s.numberCoveragePercent.toFixed(2)}%)
                  </div>
                  <div>
                    • Pares cobertos: <strong>{s.distinctPairsCount}/1.770</strong> (
                    {s.pairCoveragePercent.toFixed(2)}%)
                  </div>
                  <div>
                    • Trincas cobertas: <strong>{s.distinctTripletsCount}/34.220</strong> (
                    {s.tripletCoveragePercent.toFixed(4)}%)
                  </div>
                  <div>
                    • Interseção I(A,B): máx <strong>{s.maxSharedBetweenGames}</strong> | média{' '}
                    <strong>{s.meanSharedBetweenGames.toFixed(2)}</strong>
                  </div>
                  <div>
                    • Probabilidade por jogo: <strong>{s.singleGameProbabilityFraction}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <FourBlockScientificDistinctionPanel
            sections={comparison.structuredSections}
            traceability={comparison.traceability}
          />
        </div>
      )}
    </div>
  );
}

/**
 * 5. AiPortfolioExplanationScreen — Explicação da Carteira do Usuário (Seção 6.4)
 */
export function AiPortfolioExplanationScreen({ userId }: { readonly userId: string }) {
  const [portfolioExpl, setPortfolioExpl] = useState<PortfolioExplanationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadPortfolioExplanation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithCombinatorialAuth('/api/ai/explain/portfolio', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPortfolioExpl(data as PortfolioExplanationResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao explicar carteira.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadPortfolioExplanation();
  }, [loadPortfolioExplanation]);

  return (
    <div className="space-y-4">
      {loading && <div className="text-xs text-slate-500 p-3">Analisando sua carteira...</div>}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-300 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {portfolioExpl && (
        <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
              {portfolioExpl.summaryTitle}
            </h4>
            <button
              type="button"
              onClick={() => void loadPortfolioExplanation()}
              className="text-xs px-3 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
            >
              Atualizar Diagnóstico
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Jogos Salvos / Saldo</div>
              <div className="font-bold">
                {portfolioExpl.portfolioFactSheet.totalSavedGames} jogo(s) · R${' '}
                {(portfolioExpl.portfolioFactSheet.remainingBalanceCents / 100)
                  .toFixed(2)
                  .replace('.', ',')}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Dezenas Distintas (60)</div>
              <div className="font-bold">
                {portfolioExpl.portfolioFactSheet.distinctNumbersCount}/60 (
                {portfolioExpl.portfolioFactSheet.numberCoveragePercent.toFixed(2)}%)
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Pares Cobertos (1.770)</div>
              <div className="font-bold">
                {portfolioExpl.portfolioFactSheet.distinctPairsCount}/1.770 (
                {portfolioExpl.portfolioFactSheet.pairCoveragePercent.toFixed(2)}%)
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Trincas Cobertas (34.220)</div>
              <div className="font-bold">
                {portfolioExpl.portfolioFactSheet.distinctTripletsCount}/34.220 (
                {portfolioExpl.portfolioFactSheet.tripletCoveragePercent.toFixed(4)}%)
              </div>
            </div>
          </div>

          <FourBlockScientificDistinctionPanel
            sections={portfolioExpl.structuredSections}
            traceability={portfolioExpl.traceability}
          />
        </div>
      )}
    </div>
  );
}

/**
 * 6. AiReportScreen — Relatório Explicativo Completo e Personalizado (Seção 6.5)
 */
export function AiReportScreen({ userId }: { readonly userId: string }) {
  const [report, setReport] = useState<AiReportResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const generateReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithCombinatorialAuth('/api/ai/explain/report', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setReport(data as AiReportResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar relatório explicativo.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void generateReport();
  }, [generateReport]);

  return (
    <div className="space-y-4">
      {loading && <div className="text-xs text-slate-500 p-3">Gerando relatório explicativo...</div>}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-300 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {report && (
        <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
                Relatório Explicativo Auditável — Concurso #{report.contestNumber}
              </h4>
              <p className="text-[11px] font-mono text-slate-500">
                ID: {report.reportId} · Gerado em {report.generatedAtUtc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void generateReport()}
              className="text-xs px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
            >
              Regerar Relatório
            </button>
          </div>

          <FourBlockScientificDistinctionPanel
            sections={report.structuredSections}
            traceability={report.traceability}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Container Principal da Fase 6 (Workspace IA Explicativa)
 */
export function Phase6ExplainableAiWorkspace({
  userId,
  initialSubView = 'ASSISTANT_CHAT',
  onCloseOverlay,
}: {
  readonly userId: string;
  readonly initialSubView?: Phase6SubView;
  readonly onCloseOverlay?: () => void;
}) {
  const [subView, setSubView] = useState<Phase6SubView>(initialSubView);
  const [health, setHealth] = useState<AiHealthStatusResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadHealth() {
      try {
        const res = await fetch('/api/ai/health');
        if (!res.ok) return;
        const data = (await res.json()) as AiHealthStatusResponse;
        if (!cancelled) setHealth(data);
      } catch {
        // ignore
      }
    }
    void loadHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  const navItems: ReadonlyArray<{ readonly id: Phase6SubView; readonly label: string }> = [
    { id: 'ASSISTANT_CHAT', label: '1. Chat e Consultoria IA' },
    { id: 'NUMBER_EXPLAIN', label: '2. Explicar Dezena (01–60)' },
    { id: 'GAME_EXPLAIN', label: '3. Explicar Jogo (6 Dezenas)' },
    { id: 'STRATEGY_COMPARE', label: '4. Comparar Estratégias' },
    { id: 'PORTFOLIO_EXPLAIN', label: '5. Explicar Carteira' },
    { id: 'FULL_REPORT', label: '6. Relatório Explicativo' },
  ];

  return (
    <div className="space-y-4">
      {/* Cabeçalho Científico e Status do Provedor */}
      <div className="rounded-2xl border border-emerald-300 dark:border-emerald-900 bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
                FASE 6/10 · IA EXPLICATIVA v{health?.aiEngineVersion ?? '6.0.0'}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200">
                P(Sena) = 1 / 50.063.860
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold mt-1.5">
              Motor de Inteligência Artificial Explicativa e Auditável
            </h2>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              {health?.providerDisclosure ??
                'Explicações em Português do Brasil fundamentadas exclusivamente nos dados oficiais das Fases 3, 4 e 5.'}
            </p>
          </div>
          {onCloseOverlay && (
            <button
              type="button"
              onClick={onCloseOverlay}
              className="self-start sm:self-center px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold border border-white/20"
            >
              Voltar
            </button>
          )}
        </div>

        {/* Sub-navegação entre as 6 telas da Fase 6 */}
        <div className="flex flex-wrap gap-1.5 mt-4 pt-3 border-t border-emerald-800/70">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubView(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                subView === item.id
                  ? 'bg-emerald-400 text-emerald-950 shadow-sm'
                  : 'bg-emerald-900/50 text-emerald-100 hover:bg-emerald-800/60'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Renderização da Sub-tela ativa */}
      {subView === 'ASSISTANT_CHAT' && <AiAssistantScreen userId={userId} />}
      {subView === 'NUMBER_EXPLAIN' && <AiNumberExplanationScreen userId={userId} />}
      {subView === 'GAME_EXPLAIN' && <AiGameExplanationScreen userId={userId} />}
      {subView === 'STRATEGY_COMPARE' && <AiStrategyComparisonScreen userId={userId} />}
      {subView === 'PORTFOLIO_EXPLAIN' && <AiPortfolioExplanationScreen userId={userId} />}
      {subView === 'FULL_REPORT' && <AiReportScreen userId={userId} />}
    </div>
  );
}
