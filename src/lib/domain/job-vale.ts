import { spToday } from '@/app/admin/_ui/format'

/**
 * Vale-presente (CRM dez/2026, item 4): o contrato do vale num lugar só.
 *
 * Vive aqui — sem diretiva 'use server'/'use client' — pelo mesmo motivo do
 * `job-status.ts`: a action (server) e os formulários (client) importam daqui,
 * e um módulo 'use server' não pode exportar nada que não seja função async.
 *
 * Modelo: vale vendido e pago é um job `confirmed` com `scheduled_at` nulo, na
 * pessoa que COMPROU. O presenteado é só um nome. Nenhum status novo, nenhuma
 * coluna nova: os dados moram em `jobs.extra_data`, em quatro chaves exatas
 * (`vale`, `vale_valor`, `vale_validade`, `vale_presenteado`).
 *
 * Por que `extra_data` e não coluna: é produto sazonal (campanha de Natal),
 * com poucas linhas por ano, e nada no banco filtra por ele — o Funil separa
 * os vales em memória. Coluna nova custaria migration, view e snapshot para um
 * dado que hoje só se exibe. Quando "vale" virar consulta frequente (relatório,
 * vencimento automático, índice), promove para coluna e este módulo vira o
 * ponto de troca.
 *
 * `quoted_price` nasce igual ao valor do vale; `final_price` segue sendo o
 * total pago, preenchido na baixa. Nada soma os dois.
 */

/** Valores sugeridos da campanha. Muda todo ano: a troca é só aqui. */
export const VALE_VALORES_SUGERIDOS: readonly number[] = [300, 500, 800]

/** Validade padrão da campanha ("YYYY-MM-DD", data civil, sem fuso). */
export const VALE_VALIDADE_PADRAO = '2027-01-31'

/** Limite do nome de quem vai usar o vale. */
export const VALE_PRESENTEADO_MAX = 120

export type Vale = {
  valor: number
  /** "YYYY-MM-DD". */
  validade: string
  presenteado: string
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * "YYYY-MM-DD" que existe no calendário (recusa 2027-02-30). Aritmética em
 * UTC só para validar o dia — nenhum fuso entra na conta.
 */
export function isDateKey(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/**
 * O job carrega a marca de vale (`extra_data.vale === true`), esteja o resto
 * bem formado ou não. É o que decide "é vale"; `readVale` decide "dá pra ler".
 */
export function isVale(extraData: unknown): boolean {
  return isPlainObject(extraData) && extraData.vale === true
}

/**
 * Leitor defensivo. `null` se não é vale ou se qualquer campo veio malformado.
 * Nunca lança: o jsonb aceita qualquer coisa e a tela não pode cair por isso.
 */
export function readVale(extraData: unknown): Vale | null {
  if (!isPlainObject(extraData) || extraData.vale !== true) return null
  const valor = extraData.vale_valor
  const validade = extraData.vale_validade
  const presenteado = extraData.vale_presenteado
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) return null
  if (!isDateKey(validade)) return null
  if (typeof presenteado !== 'string') return null
  const nome = presenteado.trim()
  if (nome.length < 1 || nome.length > VALE_PRESENTEADO_MAX) return null
  return { valor, validade, presenteado: nome }
}

/**
 * "Vale em aberto": vendido, pago e ainda sem data. Ganhou data, segue o
 * fluxo normal de job confirmado (aparece em "Aguardando sessão").
 */
export function isValeAberto(
  status: string,
  scheduledAt: string | null | undefined,
  extraData: unknown
): boolean {
  return status === 'confirmed' && !scheduledAt && isVale(extraData)
}

/** Dias civis de `from` até `to` (chaves "YYYY-MM-DD"). */
function dayDiff(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000)
}

/**
 * Situação da validade a partir de hoje em São Paulo. A validade é inclusiva:
 * no próprio dia o vale ainda vale (`vencido: false`, `dias: 0`). `dias` é
 * sempre ≥ 0 — quanto falta, ou há quanto venceu. `null` se a data é inválida.
 */
export function valeValidadeSituacao(
  validade: string,
  today: string = spToday()
): { vencido: boolean; dias: number } | null {
  if (!isDateKey(validade) || !isDateKey(today)) return null
  const diff = dayDiff(today, validade)
  return diff >= 0 ? { vencido: false, dias: diff } : { vencido: true, dias: -diff }
}

/** "vence hoje" · "vence em 1 dia" · "vence em N dias" · "vencido há N dias". */
export function valeValidadeLabel(s: { vencido: boolean; dias: number }): string {
  const n = `${s.dias} ${s.dias === 1 ? 'dia' : 'dias'}`
  if (s.vencido) return `vencido há ${n}`
  return s.dias === 0 ? 'vence hoje' : `vence em ${n}`
}
