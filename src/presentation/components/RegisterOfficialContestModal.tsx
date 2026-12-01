import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { fetchWithCombinatorialAuth } from '../screens/Phase5CombinatorialScreens';

export interface RegisterOfficialContestModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly suggestedNextContestNumber: number;
  readonly firebaseUserUid: string | null;
  readonly authBusy: boolean;
  readonly onSignInClick: () => void;
  readonly onRegistered: (message: string) => Promise<void> | void;
}

function parseSixDezenasInput(raw: string): {
  readonly valid: boolean;
  readonly numbers: readonly number[];
  readonly error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, numbers: [], error: null };
  }
  const tokens = trimmed.split(/[\s,;\-|•]+/).filter((t) => t.length > 0);
  const parsed: number[] = [];
  for (const token of tokens) {
    if (!/^\d{1,2}$/.test(token)) {
      return {
        valid: false,
        numbers: [],
        error: `Valor inválido ("${token}"): informe apenas dezenas entre 01 e 60.`,
      };
    }
    const n = Number.parseInt(token, 10);
    if (!Number.isSafeInteger(n) || n < 1 || n > 60) {
      return {
        valid: false,
        numbers: [],
        error: `Dezena fora do intervalo ("${token}"): utilize inteiros entre 01 e 60.`,
      };
    }
    parsed.push(n);
  }
  if (parsed.length !== 6) {
    return {
      valid: false,
      numbers: parsed,
      error: `Informe exatamente 6 dezenas (atual: ${parsed.length}).`,
    };
  }
  const unique = Array.from(new Set(parsed)).sort((a, b) => a - b);
  if (unique.length !== 6) {
    return {
      valid: false,
      numbers: unique,
      error: 'As 6 dezenas oficiais devem ser distintas (sem repetições).',
    };
  }
  return { valid: true, numbers: unique, error: null };
}

export const RegisterOfficialContestModal: React.FC<RegisterOfficialContestModalProps> = ({
  isOpen,
  onClose,
  suggestedNextContestNumber,
  firebaseUserUid,
  authBusy,
  onSignInClick,
  onRegistered,
}) => {
  const [contestNumberInput, setContestNumberInput] = useState<string>(
    String(suggestedNextContestNumber)
  );
  const [drawDateInput, setDrawDateInput] = useState<string>('');
  const [numbersInput, setNumbersInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setContestNumberInput(String(suggestedNextContestNumber));
      setErrorMessage(null);
    }
  }, [isOpen, suggestedNextContestNumber]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const parsedDezenas = useMemo(() => parseSixDezenasInput(numbersInput), [numbersInput]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUserUid || isSubmitting) return;

    const contestNumber = Number.parseInt(contestNumberInput.trim(), 10);
    if (!Number.isSafeInteger(contestNumber) || contestNumber < 1 || contestNumber > 50000) {
      setErrorMessage('Informe um número de concurso inteiro válido (ex.: 3092).');
      return;
    }

    const trimmedDate = drawDateInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      setErrorMessage('Informe a data oficial do sorteio no formato YYYY-MM-DD (ex.: 2026-11-29).');
      return;
    }

    if (!parsedDezenas.valid) {
      setErrorMessage(
        parsedDezenas.error ?? 'Informe exatamente 6 dezenas distintas entre 01 e 60.'
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetchWithCombinatorialAuth('/api/lottery/register-official-contest', {
        expectedUserId: firebaseUserUid,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contestNumber,
          drawDate: trimmedDate,
          drawnNumbers: parsedDezenas.numbers,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        readonly error?: string;
        readonly message?: string;
      } | null;

      if (!response.ok) {
        throw new Error(
          payload?.error || `Falha ao registrar concurso oficial (HTTP ${response.status}).`
        );
      }

      const successMessage =
        payload?.message ??
        `Concurso oficial #${contestNumber} (${trimmedDate}) incorporado à base ativa.`;
      setNumbersInput('');
      setDrawDateInput('');
      await onRegistered(successMessage);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Não foi possível registrar o concurso oficial no momento.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-official-contest-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#101A15] border border-slate-200 dark:border-emerald-900/60 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-emerald-900/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h2
              id="register-official-contest-title"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-emerald-50 truncate"
            >
              Registrar Concurso Oficial Verificado
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar janela de registro de concurso"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-emerald-100 hover:bg-slate-100 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Contingência determinística caso os servidores externos estejam bloqueados pela rede.
            O concurso passa por validação estrita (6 dezenas únicas entre 01 e 60, data ISO válida
            e hash SHA-256) e atualiza imediatamente a conferência em <strong>Meus Jogos</strong>,
            sem alterar o histórico base congelado.
          </p>

          {!firebaseUserUid ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
              <p className="text-xs text-amber-900 dark:text-amber-100">
                Entre com sua conta Google para registrar um concurso oficial verificado na base
                ativa.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignInClick}
                className="w-full min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {authBusy ? 'Conectando...' : 'Entrar com Google'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="reg-contest-number"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-emerald-300/90 mb-1"
                  >
                    Concurso
                  </label>
                  <input
                    id="reg-contest-number"
                    type="number"
                    min={1}
                    max={50000}
                    required
                    value={contestNumberInput}
                    onChange={(e) => setContestNumberInput(e.target.value)}
                    placeholder="Ex.: 3092"
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B120F] border border-slate-300 dark:border-emerald-800/70 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-draw-date"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-emerald-300/90 mb-1"
                  >
                    Data (ISO)
                  </label>
                  <input
                    id="reg-draw-date"
                    type="date"
                    required
                    value={drawDateInput}
                    onChange={(e) => setDrawDateInput(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B120F] border border-slate-300 dark:border-emerald-800/70 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-drawn-numbers"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-emerald-300/90 mb-1"
                >
                  6 Dezenas Oficiais (01 a 60)
                </label>
                <input
                  id="reg-drawn-numbers"
                  type="text"
                  required
                  value={numbersInput}
                  onChange={(e) => setNumbersInput(e.target.value)}
                  placeholder="Ex.: 03, 29, 30, 39, 44, 51"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B120F] border border-slate-300 dark:border-emerald-800/70 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {parsedDezenas.numbers.length > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/50 p-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                    <span>Prévia validada (ordem crescente)</span>
                    {parsedDezenas.valid && (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />6 dezenas válidas
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {parsedDezenas.numbers.map((num, idx) => (
                      <span
                        key={`${num}-${idx}`}
                        className="h-9 rounded-full bg-emerald-600 text-white font-mono tabular-nums text-xs font-bold flex items-center justify-center shadow-xs"
                      >
                        {String(num).padStart(2, '0')}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
                >
                  {errorMessage}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-emerald-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !parsedDezenas.valid}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Registrando...' : 'Incorporar à Base Ativa'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
