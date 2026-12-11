/**
 * Sessões de um projeto (CRM dez/2026, item 2): rótulo "sessão X de Y" e as
 * regras puras que server e client precisam concordar.
 *
 * Vive aqui — sem diretiva 'use server'/'use client' — pelo mesmo motivo do
 * `job-status.ts`: a action (server) e os formulários (client) importam daqui,
 * e um módulo 'use server' não pode exportar nada que não seja função async.
 *
 * Modelo: toda linha de `jobs` é uma sessão real. A sessão 1 é a CABEÇA do
 * projeto; as seguintes apontam para ela por `parent_job_id` (um nível só). O
 * total previsto (Y) mora só na cabeça e pode ser nulo (total em aberto).
 * Nenhuma função daqui busca nada: para uma sessão filha, quem chama passa o
 * `session_total` da cabeça.
 */

/** "Sessão 2 de 3"; "Sessão 3" com total em aberto; null para sessão única. */
export function sessionLabel(
  number: number | null | undefined,
  total: number | null | undefined
): string | null {
  if (number == null) return null
  return total == null ? `Sessão ${number}` : `Sessão ${number} de ${total}`
}

/** Versão de linha de tabela: "2/3"; "3" com total em aberto; null. */
export function sessionShortLabel(
  number: number | null | undefined,
  total: number | null | undefined
): string | null {
  if (number == null) return null
  return total == null ? String(number) : `${number}/${total}`
}

/**
 * Pode ser cabeça de projeto (alvo de "Continuação de"): não é filha de
 * ninguém e é sessão única ou sessão 1. Uma cabeça órfã com número ≥ 2 (a
 * sessão anterior nunca entrou no CRM) não pode receber filhas: a numeração
 * do projeto deixaria de começar na cabeça.
 */
export function canBeSessionHead(job: {
  parent_job_id: string | null | undefined
  session_number: number | null | undefined
}): boolean {
  return job.parent_job_id == null && (job.session_number == null || job.session_number === 1)
}

/** Candidato a "Continuação de", já rotulado pelo server component. */
export type SessionHeadOption = {
  id: string
  label: string
  /** `session_total` da cabeça: pré-preenche o "de" ao escolher o pai. */
  sessionTotal: number | null
}

/** Rótulo do candidato: descrição curta + data da sessão (já formatada). */
export function sessionHeadOptionLabel(
  description: string | null | undefined,
  dateLabel: string | null | undefined
): string {
  const d = description?.trim() || 'Sem descrição'
  const short = d.length > 40 ? `${d.slice(0, 40).trimEnd()}…` : d
  return `${short} · ${dateLabel || 'sem data'}`
}

/* ------------------------------------------------------------------
   Formulário (NewJob e JobDetail usam o mesmo estado e a mesma leitura)
   ------------------------------------------------------------------ */

/** Valor do Select "Continuação de" para "Sessão anterior não está no CRM". */
export const NO_PARENT = 'none'

/** Estado cru dos controles. `parentId` '' = nada escolhido ainda. */
export type SessionFormState = {
  enabled: boolean
  number: string
  total: string
  parentId: string
}

export const SESSION_FORM_OFF: SessionFormState = {
  enabled: false,
  number: '1',
  total: '',
  parentId: '',
}

/** Forma do campo `session` das actions. */
export type SessionPayload = {
  number: number
  total: number | null
  parentJobId: string | null
}

/**
 * Estado → payload, com os erros que dá pra dar ao lado do campo. As regras
 * que dependem do banco (pai, irmãs, colisão) ficam com a action.
 */
export function sessionFromForm(
  s: SessionFormState
): { ok: true; value: SessionPayload } | { ok: false; error: string } {
  const number = Number(s.number.trim())
  if (!Number.isInteger(number) || number < 1) {
    return { ok: false, error: 'Número da sessão inválido.' }
  }
  const t = s.total.trim()
  const total = t === '' ? null : Number(t)
  if (total !== null && (!Number.isInteger(total) || total < 1)) {
    return { ok: false, error: 'Total de sessões inválido.' }
  }
  if (total !== null && total < number) {
    return { ok: false, error: 'O total não pode ser menor que o número da sessão.' }
  }
  if (number === 1) return { ok: true, value: { number, total, parentJobId: null } }
  if (s.parentId === '') {
    return { ok: false, error: 'Escolhe de qual job esta sessão é continuação.' }
  }
  return {
    ok: true,
    value: { number, total, parentJobId: s.parentId === NO_PARENT ? null : s.parentId },
  }
}

/**
 * Forma comparável do estado, para o `dirty`: campos escondidos (X, Y e pai
 * com o checkbox desmarcado; pai com X = 1) não contam como mudança.
 */
export function sessionFormKey(s: SessionFormState): string {
  if (!s.enabled) return 'off'
  const n = s.number.trim()
  const parent = Number(n) >= 2 ? s.parentId : ''
  return `${n}|${s.total.trim()}|${parent}`
}
