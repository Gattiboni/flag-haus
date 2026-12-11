import { requireOperator } from '@/lib/auth/gate'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatBRL, formatPhoneBR, formatRelativeTime } from '@/lib/format'
import { formatDateBR, formatDateTimeShortBR, spToday } from '@/app/admin/_ui/format'
import { QueueTable, type QueueJob, type QueueVale } from './QueueTable'
import type { JobStatus } from '@/lib/domain/job-status'
import { sessionShortLabel } from '@/lib/domain/job-session'
import {
  isVale,
  isValeAberto,
  readVale,
  valeValidadeLabel,
  valeValidadeSituacao,
} from '@/lib/domain/job-vale'
import { Alert, Badge, Card, CardHeader } from '@/components/ui'

/**
 * Home do admin = a FILA (#4b). Não é dashboard: é o que precisa da mão do
 * Julio hoje, em ordem de urgência. Uma query só (service_role, atrás do gate),
 * agrupada em memória em cinco seções. "Vales em aberto" (item 4) são jobs
 * `confirmed` sem data marcados como vale-presente: saem de "Aguardando
 * sessão" até o presenteado marcar.
 *
 * A distinção que quebra código descuidado: `quoted` não significa "sem preço".
 * Quem separa "ainda não orçei" de "orçei e o cliente sumiu" é o quoted_price,
 * não o status. Por isso os grupos 1 e 2 filtram por quoted_price, não só pelo
 * enum.
 */

// Postgres numeric chega do PostgREST como number ou string; normaliza.
function toNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isNaN(n) ? null : n
}

function truncate(s: string | null | undefined, n = 80): string {
  if (!s) return '—'
  const t = s.trim()
  return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t
}

type PersonJoin = { name: string | null; phone: string | null } | null

type JobRow = {
  id: string
  status: JobStatus
  quoted_price: number | string | null
  final_price: number | string | null
  deposit_amount: number | string | null
  created_at: string
  scheduled_at: string | null
  description: string | null
  body_region: string | null
  session_number: number | null
  session_total: number | null
  parent_job_id: string | null
  extra_data: unknown
  people: PersonJoin | PersonJoin[]
}

function person(row: JobRow): { name: string | null; phone: string | null } {
  const p = Array.isArray(row.people) ? row.people[0] : row.people
  return { name: p?.name ?? null, phone: p?.phone ?? null }
}

/**
 * Dados do vale para a linha. `open` = vale em aberto: só aí a validade
 * aparece, porque é o grupo em que ela é o assunto. Vale com dados malformados
 * ainda leva a etiqueta (a marca é o que manda), só sem valor e validade.
 */
function toQueueVale(row: JobRow, today: string): QueueVale | null {
  if (!isVale(row.extra_data)) return null
  const vale = readVale(row.extra_data)
  const open = isValeAberto(row.status, row.scheduled_at, row.extra_data)
  const situacao = vale && open ? valeValidadeSituacao(vale.validade, today) : null
  return {
    presenteado: vale?.presenteado ?? '',
    valorLabel: vale ? formatBRL(vale.valor) : '',
    validadeLabel: situacao && vale ? `até ${formatDateBR(vale.validade)}` : '',
    situacaoLabel: situacao ? valeValidadeLabel(situacao) : '',
    vencido: situacao?.vencido ?? false,
  }
}

/** `headTotals`: id da cabeça → `session_total`, para o "de Y" das filhas. */
function toQueueJob(
  row: JobRow,
  headTotals: Map<string, number | null>,
  today: string
): QueueJob {
  const { name, phone } = person(row)
  const total = row.parent_job_id
    ? (headTotals.get(row.parent_job_id) ?? null)
    : row.session_total
  const phoneFmt = formatPhoneBR(phone)
  return {
    id: row.id,
    displayName: name?.trim() || phoneFmt,
    phone: phoneFmt,
    bodyRegion: row.body_region ?? '',
    description: truncate(row.description),
    sessionLabel: sessionShortLabel(row.session_number, total) ?? '',
    quotedPriceLabel: formatBRL(row.quoted_price),
    ageLabel: formatRelativeTime(row.created_at),
    // Vazio (não "—") quando não há data: a linha não reserva espaço pra uma
    // sessão que não existe. Quem tem data é minoria fora de "Aguardando sessão".
    scheduledLabel: row.scheduled_at ? formatDateTimeShortBR(row.scheduled_at) : '',
    status: row.status,
    finalPrice: toNum(row.final_price),
    depositAmount: toNum(row.deposit_amount),
    vale: toQueueVale(row, today),
  }
}

export default async function AdminQueuePage() {
  await requireOperator()

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('jobs')
    .select(
      'id, status, quoted_price, final_price, deposit_amount, created_at, scheduled_at, description, body_region, session_number, session_total, parent_job_id, extra_data, people(name, phone)'
    )
    .is('deleted_at', null)
    .in('status', ['quoted', 'confirmed', 'no_response'])
    // O mais antigo primeiro: a fila é sobre quem espera há mais tempo.
    .order('created_at', { ascending: true })

  if (error) {
    console.error('[admin/queue] load failed:', error.message)
    return (
      <div>
        <Header />
        <Alert variant="warning" title="Não foi possível carregar a fila agora">
          Recarrega a página em instantes.
        </Alert>
      </div>
    )
  }

  const rows = (data ?? []) as JobRow[]

  // O Y de uma filha mora na cabeça, que pode estar fora da fila (executada,
  // por exemplo). Segunda query só quando há filha — e nunca derruba a fila:
  // sem ela, a filha mostra só o número.
  const headIds = [...new Set(rows.map((r) => r.parent_job_id).filter((v): v is string => !!v))]
  const headTotals = new Map<string, number | null>()
  if (headIds.length > 0) {
    const { data: heads, error: headsErr } = await admin
      .from('jobs')
      .select('id, session_total')
      .in('id', headIds)
    if (headsErr) console.error('[admin/queue] heads load failed:', headsErr.message)
    for (const h of (heads ?? []) as Array<{ id: string; session_total: number | null }>) {
      headTotals.set(h.id, h.session_total)
    }
  }

  // Agrupamento em memória. A ordem ASC da query se preserva dentro de cada
  // grupo (filter mantém a ordem original).
  const needsPrice: QueueJob[] = []
  const awaitingReply: QueueJob[] = []
  const openVales: Array<{ job: QueueJob; validade: string }> = []
  const awaitingSession: QueueJob[] = []
  const noResponse: QueueJob[] = []

  const today = spToday()
  for (const row of rows) {
    const job = toQueueJob(row, headTotals, today)
    if (row.status === 'quoted') {
      if (toNum(row.quoted_price) === null) needsPrice.push(job)
      else awaitingReply.push(job)
    } else if (isValeAberto(row.status, row.scheduled_at, row.extra_data)) {
      openVales.push({ job, validade: readVale(row.extra_data)?.validade ?? '' })
    } else if (row.status === 'confirmed') {
      awaitingSession.push(job)
    } else if (row.status === 'no_response') {
      noResponse.push(job)
    }
  }

  // Validade mais próxima primeiro (chave "YYYY-MM-DD" ordena como texto).
  // Vale malformado, sem validade legível, vai para o fim. `sort` é estável:
  // empate mantém a ordem de criação da query.
  const valesSorted = openVales
    .sort((a, b) => {
      if (!a.validade || !b.validade) return a.validade ? -1 : b.validade ? 1 : 0
      return a.validade.localeCompare(b.validade)
    })
    .map((v) => v.job)

  const total =
    needsPrice.length +
    awaitingReply.length +
    valesSorted.length +
    awaitingSession.length +
    noResponse.length

  return (
    <div>
      <Header />

      <div className="flex flex-col gap-fh-5">
        <Group title="Precisa de preço" jobs={needsPrice} />
        <Group title="Aguardando resposta" jobs={awaitingReply} />
        <Group title="Vales em aberto" jobs={valesSorted} />
        <Group title="Aguardando sessão" jobs={awaitingSession} />
        <Group title="Sem resposta" jobs={noResponse} />
      </div>

      <p className="fh-micro mt-fh-5">
        {total} {total === 1 ? 'job' : 'jobs'} na fila
      </p>
    </div>
  )
}

function Header() {
  return <h1 className="mb-fh-6">Fila de trabalho</h1>
}

function Group({ title, jobs }: { title: string; jobs: QueueJob[] }) {
  return (
    <Card as="section">
      <CardHeader
        title={title}
        action={<Badge variant="neutral">{jobs.length}</Badge>}
      />
      <QueueTable jobs={jobs} />
    </Card>
  )
}
