/**
 * MÓDULO 5: NAVIGATION — Especificação dos 9 Módulos de Navegação (Seção 9)
 *
 * Módulos obrigatórios:
 * 1. Início
 * 2. Estatísticas
 * 3. Quentes
 * 4. Frias
 * 5. Gerador
 * 6. Simulador
 * 7. Histórico
 * 8. Minhas apostas
 * 9. Configurações
 */

export enum AppModuleRoute {
  INICIO = 'INICIO',
  ESTATISTICAS = 'ESTATISTICAS',
  QUENTES = 'QUENTES',
  FRIAS = 'FRIAS',
  GERADOR = 'GERADOR',
  SIMULADOR = 'SIMULADOR',
  HISTORICO = 'HISTORICO',
  MINHAS_APOSTAS = 'MINHAS_APOSTAS',
  CONFIGURACOES = 'CONFIGURACOES',
}

export interface NavigationModuleDescriptor {
  readonly route: AppModuleRoute;
  readonly indexNumber: number;
  readonly label: string;
  readonly shortLabel: string;
  readonly targetPhase: string;
  readonly description: string;
  readonly phase1Status: string;
  readonly showInBottomBar: boolean;
}

export const NAVIGATION_MODULES: readonly NavigationModuleDescriptor[] = Object.freeze([
  {
    route: AppModuleRoute.INICIO,
    indexNumber: 1,
    label: 'Início',
    shortLabel: 'Início',
    targetPhase: 'Fase 1/10 (Ativo)',
    description:
      'Painel principal com estado da base oficial, orçamento em centavos, estratégia MISTA e atalhos para todos os módulos.',
    phase1Status: 'IMPLEMENTADO NA FASE 1',
    showInBottomBar: true,
  },
  {
    route: AppModuleRoute.ESTATISTICAS,
    indexNumber: 2,
    label: 'Estatísticas',
    shortLabel: 'Estatísticas',
    targetPhase: 'Fase 3/10',
    description:
      'Frequência acumulada, janelas de 50/100/200 concursos, distribuição de atrasos, paridade, faixas de dezenas, soma e sequências.',
    phase1Status: 'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS',
    showInBottomBar: true,
  },
  {
    route: AppModuleRoute.QUENTES,
    indexNumber: 3,
    label: 'Quentes',
    shortLabel: 'Quentes',
    targetPhase: 'Fase 3/10',
    description:
      'Dezenas com maior frequência observada dentro da janela estatística selecionada (sem atribuir maior probabilidade futura).',
    phase1Status: 'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS',
    showInBottomBar: false,
  },
  {
    route: AppModuleRoute.FRIAS,
    indexNumber: 4,
    label: 'Frias',
    shortLabel: 'Frias',
    targetPhase: 'Fase 3/10',
    description:
      'Dezenas com menor frequência observada e/ou maior atraso atual separado da frequência acumulada.',
    phase1Status: 'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS',
    showInBottomBar: false,
  },
  {
    route: AppModuleRoute.GERADOR,
    indexNumber: 5,
    label: 'Gerador',
    shortLabel: 'Gerador',
    targetPhase: 'Fase 4–5/10',
    description:
      'Motor combinatório experimental da estratégia MISTA (2–3 quentes, 1–2 intermediárias, 1–2 frias) limitado ao orçamento.',
    phase1Status: 'CONTRATO DEFINIDO — GERAÇÃO REAL BLOQUEADA NA FASE 1',
    showInBottomBar: true,
  },
  {
    route: AppModuleRoute.SIMULADOR,
    indexNumber: 6,
    label: 'Simulador',
    shortLabel: 'Simulador',
    targetPhase: 'Fase 6–7/10',
    description:
      'Avaliação retrospectiva determinística sem vazamento temporal (Zero Data Leakage) contra concursos históricos.',
    phase1Status: 'CONTRATO DEFINIDO — SIMULAÇÃO BLOQUEADA NA FASE 1',
    showInBottomBar: false,
  },
  {
    route: AppModuleRoute.HISTORICO,
    indexNumber: 7,
    label: 'Histórico',
    shortLabel: 'Histórico',
    targetPhase: 'Fase 2/10',
    description:
      'Repositório auditável de concursos oficiais da CAIXA com verificação de hash SHA-256 e controle de idempotência.',
    phase1Status: 'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS',
    showInBottomBar: true,
  },
  {
    route: AppModuleRoute.MINHAS_APOSTAS,
    indexNumber: 8,
    label: 'Minhas apostas',
    shortLabel: 'Apostas',
    targetPhase: 'Fase 5/10',
    description:
      'Organização de jogos registrados e sessões de orçamento isoladas por UID no Cloud Firestore.',
    phase1Status: 'ISOLAMENTO POR UID CONFIGURADO — SEM JOGOS GERADOS NA FASE 1',
    showInBottomBar: false,
  },
  {
    route: AppModuleRoute.CONFIGURACOES,
    indexNumber: 9,
    label: 'Configurações',
    shortLabel: 'Ajustes',
    targetPhase: 'Fase 1/10 (Ativo)',
    description:
      'Configuração de orçamento por concurso em centavos, parâmetros da estratégia MISTA, autenticação Firebase e auditoria técnica.',
    phase1Status: 'IMPLEMENTADO NA FASE 1',
    showInBottomBar: true,
  },
]);
