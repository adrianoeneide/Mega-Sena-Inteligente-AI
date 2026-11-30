/**
 * MÓDULO 5: PRESENTATION / COMPONENTS — Root Error Boundary Resiliente
 *
 * Impede que qualquer exceção inesperada na montagem ou renderização do React deixe `#root`
 * em branco silenciosamente, exibindo recuperação amigável em pt-BR sem expor stack traces.
 */

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface AppErrorBoundaryProps {
  readonly children: React.ReactNode;
}

interface AppErrorBoundaryState {
  readonly hasError: boolean;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  public constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  public static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(): void {
    // Mantém o estado de fallback resiliente sem expor stack traces sensíveis na UI.
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex items-center justify-center bg-[#0B110E] text-[#ECFDF5] p-6"
        >
          <div className="max-w-md w-full rounded-2xl border border-emerald-900 bg-[#131C18] p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-base font-bold text-emerald-50">
                  Não foi possível exibir esta tela
                </h1>
                <p className="text-xs text-slate-300">MEGA SENA INTELIGENTE AI</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Ocorreu uma falha inesperada durante o carregamento da interface. Recarregue o
              aplicativo para restaurar o estado inicial com segurança.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              aria-label="Recarregar aplicativo"
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Recarregar aplicativo</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
