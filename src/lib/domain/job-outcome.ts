import { JOB_STATUSES, type JobStatus } from '@/lib/domain/job-status'

/**
 * O que o seletor de Status do admin oferece × o que o banco guarda (CRM
 * dez/2026, item 3). Fonte única, sem diretiva, pelo mesmo motivo do
 * `job-status.ts`: server e client importam daqui.
 *
 * Por que "Sinal perdido" NÃO é status: o job foi cancelado — é isso que o
 * Funil, a `v_person_operational_status` e o calendário precisam saber, e
 * nenhum deles muda de comportamento por causa do sinal. O que muda é um fato
 * financeiro (o dinheiro do sinal ficou com o estúdio), e fato financeiro mora
 * em coluna própria: `deposit_kept`. Um sexto valor no enum obrigaria toda
 * query que hoje filtra `cancelled` a lembrar dele, e esquecer em uma só já
 * contaria o job como ativo. Por isso a escolha existe só na tela: ao gravar,
 * vira `status = 'cancelled'` + `deposit_kept = true`; ao ler, volta.
 */

/**
 * Chave só de UI. Não é nome de status nem de coluna, e nunca sai do client:
 * `outcomeToJob` a desfaz antes de qualquer payload.
 */
export const DEPOSIT_LOST = 'ui_deposit_lost' as const

export type JobOutcome = JobStatus | typeof DEPOSIT_LOST

/** Ordem do select: sinal perdido logo depois de cancelado, que é o que ele é. */
export const JOB_OUTCOMES: readonly JobOutcome[] = JOB_STATUSES.flatMap((s) =>
  s === 'cancelled' ? [s, DEPOSIT_LOST] : [s]
)

export const JOB_OUTCOME_LABELS: Record<JobOutcome, string> = {
  quoted: 'A orçar',
  confirmed: 'Confirmado',
  executed: 'Executado',
  cancelled: 'Cancelado',
  [DEPOSIT_LOST]: 'Sinal perdido',
  no_response: 'Sem resposta',
}

export const JOB_OUTCOME_OPTIONS = JOB_OUTCOMES.map((o) => ({
  value: o,
  label: JOB_OUTCOME_LABELS[o],
}))

/** Banco → tela. `deposit_kept` fora de `cancelled` não acontece (check do banco). */
export function outcomeFromJob(status: JobStatus, depositKept: boolean | null | undefined): JobOutcome {
  return status === 'cancelled' && depositKept === true ? DEPOSIT_LOST : status
}

/** Tela → colunas reais. É o único caminho da escolha até a action. */
export function outcomeToJob(outcome: JobOutcome): { status: JobStatus; depositKept: boolean } {
  return outcome === DEPOSIT_LOST
    ? { status: 'cancelled', depositKept: true }
    : { status: outcome, depositKept: false }
}

/**
 * Etiqueta de status nas listas. Sinal perdido usa a variante `cancelled` do
 * Badge (não há variante própria): é um cancelado, e o rótulo + valor ao lado
 * já fazem a diferença.
 */
export function jobStatusTag(
  status: JobStatus,
  depositKept: boolean | null | undefined
): { label: string; variant: JobStatus; depositLost: boolean } {
  const outcome = outcomeFromJob(status, depositKept)
  return {
    label: JOB_OUTCOME_LABELS[outcome],
    variant: status,
    depositLost: outcome === DEPOSIT_LOST,
  }
}
