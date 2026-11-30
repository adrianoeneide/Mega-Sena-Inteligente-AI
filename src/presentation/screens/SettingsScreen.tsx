/**
 * MÓDULO 4: PRESENTATION — Tela de Configurações, Orçamento em Centavos, Autenticação Firebase e Validador Interativo
 */

import React, { useState } from 'react';
import {
  CheckCircle2,
  Coins,
  LogIn,
  LogOut,
  ShieldCheck,
  Sliders,
  XCircle,
} from 'lucide-react';
import { INITIAL_PRODUCT_CONFIG } from '../../core/AppConfig';
import { MonetaryCents } from '../../core/MonetaryValue';
import { AppUiState } from '../viewmodel/useAppViewModel';

interface SettingsScreenProps {
  readonly state: AppUiState;
  readonly onUpdateBudget: (brlBudget: string, brlUnitPrice: string) => Promise<void>;
  readonly onGoogleSignIn: () => Promise<void>;
  readonly onSignOut: () => Promise<void>;
  readonly onValidateNumbers: (rawInput: string) => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  state,
  onUpdateBudget,
  onGoogleSignIn,
  onSignOut,
  onValidateNumbers,
}) => {
  const [budgetInput, setBudgetInput] = useState<string>(
    (state.configuredBudgetCents / 100).toFixed(2).replace('.', ',')
  );
  const [unitPriceInput, setUnitPriceInput] = useState<string>(
    (state.unitBetPriceCents / 100).toFixed(2).replace('.', ',')
  );
  const [numbersTestInput, setNumbersTestInput] = useState<string>('04 12 23 38 45 59');

  const comp = INITIAL_PRODUCT_CONFIG.experimentalComposition;

  const handleBudgetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateBudget(budgetInput, unitPriceInput);
  };

  const handleTestNumbers = (e: React.FormEvent) => {
    e.preventDefault();
    onValidateNumbers(numbersTestInput);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#1E2421]">
          Configurações do Produto e Segurança
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Gerencie o orçamento por concurso em centavos inteiros, parâmetros da estratégia MISTA,
          autenticação Firebase e teste os validadores determinísticos da Fase 1.
        </p>
      </div>

      {state.authErrorMessage && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm flex items-start gap-3"
        >
          <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <span>{state.authErrorMessage}</span>
        </div>
      )}

      {state.operationFeedback && (
        <div
          role="status"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-[#064E3B] text-sm flex items-start gap-3"
        >
          <CheckCircle2 className="w-5 h-5 text-[#064E3B] shrink-0 mt-0.5" />
          <span>{state.operationFeedback}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Controle Orçamentário em Centavos */}
        <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Coins className="w-5 h-5 text-[#064E3B]" />
              <h2 className="text-lg font-bold text-[#1E2421]">
                Orçamento por Concurso (Centavos Inteiros)
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500">Moeda: BRL</span>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Todos os cálculos financeiros utilizam números inteiros em centavos (sem{' '}
            <code>Float</code> ou <code>Double</code>). O preço da aposta simples é mantido como
            configuração atualizável conforme tabela oficial vigente.
          </p>

          <form onSubmit={handleBudgetSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="budget-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Orçamento por Concurso (R$)
                </label>
                <input
                  id="budget-input"
                  type="text"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm focus:outline-none focus:border-[#064E3B]"
                  placeholder="30,00"
                />
              </div>

              <div>
                <label
                  htmlFor="unit-price-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Preço Aposta Simples 6 Dezenas (R$)
                </label>
                <input
                  id="unit-price-input"
                  type="text"
                  value={unitPriceInput}
                  onChange={(e) => setUnitPriceInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm focus:outline-none focus:border-[#064E3B]"
                  placeholder="5,00"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200 text-xs font-mono space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Orçamento em centavos:</span>
                <span className="font-bold text-[#1E2421]">
                  {state.configuredBudgetCents} centavos (
                  {MonetaryCents.fromCents(state.configuredBudgetCents).formatBRL()})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Preço unitário em centavos:</span>
                <span className="font-bold text-[#1E2421]">
                  {state.unitBetPriceCents} centavos (
                  {MonetaryCents.fromCents(state.unitBetPriceCents).formatBRL()})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Jogos simples comportados:</span>
                <span className="font-bold text-[#064E3B]">
                  {state.budgetAllocation.maxAffordableGames} jogos
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Saldo remanescente não utilizado:</span>
                <span className="font-bold text-slate-700">
                  {MonetaryCents.fromCents(state.budgetAllocation.remainingBalanceCents).formatBRL()}{' '}
                  ({state.budgetAllocation.remainingBalanceCents} centavos)
                </span>
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] text-white font-semibold text-sm hover:bg-[#043927] transition-colors cursor-pointer"
            >
              Salvar Configuração de Orçamento
            </button>
          </form>
        </section>

        {/* Card 2: Firebase Authentication & Isolamento por UID */}
        <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#064E3B]" />
                <h2 className="text-lg font-bold text-[#1E2421]">
                  Firebase Authentication & Cloud Firestore
                </h2>
              </div>
              <span className="text-xs font-mono text-[#064E3B]">Zero-Trust ABAC</span>
            </div>

            <div className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200 text-xs font-mono space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Projeto Firebase:</span>
                <span className="font-bold text-[#1E2421] truncate">
                  {state.firebaseDiag?.projectId ?? 'Verificando...'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Status Firestore:</span>
                <span className="font-bold text-[#064E3B]">
                  {state.firebaseDiag?.statusMessage ?? 'Conectando...'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Usuário Autenticado:</span>
                <span className="font-bold text-[#1E2421] truncate">
                  {state.currentUser
                    ? `${state.currentUser.email ?? state.currentUser.uid}`
                    : 'Não autenticado (Sessão anônima bloqueada para escrita)'}
                </span>
              </div>
            </div>

            <div className="space-y-2 text-xs text-slate-600">
              <p>
                <strong>Política de Segurança Implantada (`firestore.rules`):</strong>
              </p>
              <p>
                • Dados históricos oficiais (<code>/contests</code> e{' '}
                <code>/statistical_snapshots</code>): somente leitura pública de registros{' '}
                <code>VALIDATED</code>; escrita via cliente bloqueada.
              </p>
              <p>
                • Dados pessoais, orçamento e sessões (<code>/users/&#123;userId&#125;/...</code>):
                isolamento estrito por UID e verificação de e-mail.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            {state.currentUser ? (
              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-800 text-white font-semibold text-sm hover:bg-slate-900 transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Encerrar Sessão Firebase</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoogleSignIn}
                className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] text-white font-semibold text-sm hover:bg-[#043927] transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Autenticar com Google (Firebase Auth Real)</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Card 3: Parâmetros da Estratégia MISTA e Validador Interativo de Dezenas */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-[#064E3B]" />
            <h2 className="text-lg font-bold text-[#1E2421]">
              Parâmetros da Estratégia MISTA & Validador de Dezenas (Seções 4 e 11)
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Exatamente 6 dezenas distintas · Intervalo 01 a 60
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono">
          <div className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
            <p className="text-slate-500">Dezenas Quentes</p>
            <p className="text-base font-bold text-[#064E3B] mt-1">
              {comp.hotMin} a {comp.hotMax} dezenas por jogo
            </p>
            <p className="text-slate-600 mt-1">Maior frequência observada na janela selecionada</p>
          </div>
          <div className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
            <p className="text-slate-500">Dezenas Intermediárias</p>
            <p className="text-base font-bold text-[#1E2421] mt-1">
              {comp.intermediateMin} a {comp.intermediateMax} dezenas por jogo
            </p>
            <p className="text-slate-600 mt-1">Frequência intermediária na janela estatística</p>
          </div>
          <div className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
            <p className="text-slate-500">Dezenas Frias</p>
            <p className="text-base font-bold text-[#1E2421] mt-1">
              {comp.coldMin} a {comp.coldMax} dezenas por jogo
            </p>
            <p className="text-slate-600 mt-1">Menor frequência e/ou maior atraso atual</p>
          </div>
        </div>

        <form onSubmit={handleTestNumbers} className="space-y-3">
          <label
            htmlFor="validator-input"
            className="block text-xs font-semibold text-slate-700"
          >
            Testar Validador Determinístico de 6 Dezenas (experimente inserir repetidas, &lt; 01 ou
            &gt; 60):
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="validator-input"
              type="text"
              value={numbersTestInput}
              onChange={(e) => setNumbersTestInput(e.target.value)}
              className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 font-mono text-sm focus:outline-none focus:border-[#064E3B]"
              placeholder="Ex: 04 12 23 38 45 59"
            />
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] text-white font-semibold text-sm hover:bg-[#043927] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Validar Conjunto
            </button>
          </div>
        </form>

        {state.lastValidationPlaygroundOutcome && (
          <div
            className={`p-4 rounded-xl border text-xs font-mono ${
              state.lastValidationPlaygroundOutcome.valid
                ? 'bg-emerald-50 border-emerald-200 text-[#064E3B]'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {state.lastValidationPlaygroundOutcome.valid ? (
              <p className="font-bold">
                VÁLIDO: Exatamente 6 dezenas distintas dentro do intervalo oficial [01..60].
              </p>
            ) : (
              <div className="space-y-1">
                <p className="font-bold">REJEITADO PELO VALIDADOR DE DOMÍNIO:</p>
                {state.lastValidationPlaygroundOutcome.errors.map((err, i) => (
                  <p key={i}>• {err}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
