'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { CalendarCheck } from 'lucide-react'
import { updateJob, type UpdateJobInput } from '@/app/actions/admin-jobs'
import type { JobStatus } from '@/lib/domain/job-status'
import {
  DEPOSIT_LOST,
  JOB_OUTCOME_OPTIONS,
  outcomeToJob,
  type JobOutcome,
} from '@/lib/domain/job-outcome'
import { Badge, Button, Input, Select } from '@/components/ui'

/**
 * Vale-presente da linha (item 4), já formatado pelo server. Sem edição
 * inline: os campos do vale se editam no detalhe do job.
 */
export type QueueVale = {
  /** Quem vai usar. '' se o dado do vale veio malformado. */
  presenteado: string
  /** Valor do vale em BRL. '' se malformado. */
  valorLabel: string
  /** "até 31/01/2027". '' fora de "Vales em aberto". */
  validadeLabel: string
  /** "vence em 12 dias" / "vencido há 3 dias". '' fora de "Vales em aberto". */
  situacaoLabel: string
  vencido: boolean
}

export type QueueJob = {
  id: string
  displayName: string // nome, ou telefone formatado se não há nome
  phone: string // formatado BR (— se ausente)
  bodyRegion: string
  description: string // já truncado
  /** "2/3" (sessão X de Y). '' para sessão única. */
  sessionLabel: string
  quotedPriceLabel: string // BRL ou —
  ageLabel: string // tempo relativo
  /** Data/hora da sessão já formatada. '' quando não há data marcada. */
  scheduledLabel: string
  status: JobStatus
  finalPrice: number | null // cru, pro input
  depositAmount: number | null // cru, pro input de "Sinal perdido"
  /** Vale-presente; null para job comum. */
  vale: QueueVale | null
}

// Grid compartilhado entre cabeçalho e linhas pra manter as colunas alinhadas.
// Em telas estreitas colapsa pra uma coluna (cards empilhados).
const GRID =
  'grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_0.7fr_minmax(0,1.7fr)_0.8fr_0.8fr_1fr_0.9fr] md:items-center gap-x-fh-3 gap-y-fh-1'

export function QueueTable({ jobs }: { jobs: QueueJob[] }) {
  if (jobs.length === 0) {
    return <p className="fh-micro py-fh-2">Nada aqui.</p>
  }

  return (
    <div className="overflow-x-auto">
      <div className="md:min-w-[720px]">
        <div
          className={`${GRID} hidden md:grid fh-eyebrow border-b border-fh-subtle pb-fh-2`}
        >
          <span>Cliente</span>
          <span>Região</span>
          <span>Descrição</span>
          <span>Orçado</span>
          <span>Idade</span>
          <span>Status</span>
          <span>Preço final</span>
        </div>

        <ul>
          {jobs.map((job) => (
            <QueueRow key={job.id} job={job} />
          ))}
        </ul>
      </div>
    </div>
  )
}

function QueueRow({ job }: { job: QueueJob }) {
  const initialFinal = job.finalPrice === null ? '' : String(job.finalPrice)
  const initialDeposit = job.depositAmount === null ? '' : String(job.depositAmount)

  // A fila só tem quoted/confirmed/no_response: a escolha inicial é sempre o
  // próprio status (sinal perdido é cancelado, e cancelado não está aqui).
  const [status, setStatus] = useState<JobOutcome>(job.status)
  const [finalPrice, setFinalPrice] = useState(initialFinal)
  const [deposit, setDeposit] = useState(initialDeposit)
  const depositMode = status === DEPOSIT_LOST
  // Baseline = valores salvos. Após um save bem-sucedido, viram os novos
  // valores atuais, então o botão Salvar some sem depender do re-render do
  // servidor.
  const [baseStatus, setBaseStatus] = useState<JobOutcome>(job.status)
  const [baseFinal, setBaseFinal] = useState(initialFinal)
  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()

  // Em "Sinal perdido" o campo da linha é o sinal; o preço final digitado
  // antes fica de lado (não conta como mudança nem vai no payload).
  const dirty =
    status !== baseStatus || (!depositMode && finalPrice.trim() !== baseFinal.trim())

  function parseMoney(raw0: string): { ok: true; value: number | null } | { ok: false } {
    const raw = raw0.trim()
    if (raw === '') return { ok: true, value: null }
    const n = Number(raw.replace(',', '.'))
    if (Number.isNaN(n) || n < 0) return { ok: false }
    return { ok: true, value: n }
  }

  function handleSave() {
    if (!dirty || saving) return
    setError(null)

    const payload: UpdateJobInput = { jobId: job.id }

    if (depositMode) {
      // Um toque: cancelado + marca + valor, numa chamada só. Sem valor, nem
      // chama a action — o erro é o mesmo que ela daria.
      const d = parseMoney(deposit)
      if (!d.ok || d.value === null || d.value <= 0) {
        setError('Informa o valor do sinal.')
        return
      }
      const next = outcomeToJob(DEPOSIT_LOST)
      payload.status = next.status
      payload.depositKept = next.depositKept
      payload.depositAmount = d.value
    } else {
      const parsed = parseMoney(finalPrice)
      if (!parsed.ok) {
        setError('Preço inválido.')
        return
      }
      if (status !== baseStatus) payload.status = outcomeToJob(status).status
      if (finalPrice.trim() !== baseFinal.trim()) payload.finalPrice = parsed.value
    }

    startSaving(async () => {
      const res = await updateJob(payload)
      if (res.status === 'ok') {
        // Sucesso: fixa o novo baseline. Se o grupo mudou, o revalidatePath
        // remonta esta linha no grupo certo com props novas; se não, o botão
        // Salvar apenas some, valores preservados.
        setBaseStatus(status)
        setBaseFinal(finalPrice.trim())
        setError(null)
      } else {
        // Erro: mensagem na linha, valores NÃO revertidos.
        setError(
          res.status === 'invalid' ? res.reason : 'Não deu pra salvar. Tenta de novo.'
        )
      }
    })
  }

  return (
    <li
      className={`${GRID} border-b border-fh-subtle py-fh-3 ${
        saving ? 'opacity-60' : ''
      }`}
    >
      <div className="min-w-0">
        <Link href={`/admin/jobs/${job.id}`} className="block truncate">
          {job.displayName}
        </Link>
        <div className="fh-micro fh-tnum">{job.phone}</div>
        {/* A data da sessão (#4d) mora aqui, colada no cliente, e não numa
            oitava coluna: só "Aguardando sessão" costuma tê-la, e uma coluna
            vazia em três das quatro seções custaria largura em todas elas.
            Renderiza onde existir — job com data ainda não confirmada também é
            compromisso marcado. */}
        {/* Vale colado no cliente, como a data: quem compra é o cliente da
            linha, quem usa é o presenteado. O valor do vale aparece aqui
            mesmo com "Orçado" ao lado: os dois nascem iguais, mas o orçado
            pode ser editado depois e o vale vendido não muda com ele. */}
        {job.vale && (
          <div className="fh-micro flex flex-wrap items-center gap-fh-1 mt-fh-1">
            <Badge variant="neutral">Vale</Badge>
            {job.vale.presenteado && (
              <span className="truncate">para {job.vale.presenteado}</span>
            )}
            {job.vale.valorLabel && (
              <span className="fh-tnum whitespace-nowrap">· {job.vale.valorLabel}</span>
            )}
          </div>
        )}
        {job.vale?.situacaoLabel && (
          <div className="fh-micro fh-tnum flex flex-wrap items-center gap-fh-1 mt-fh-1">
            <span>{job.vale.validadeLabel}</span>
            <Badge variant={job.vale.vencido ? 'critical' : 'warning'}>
              {job.vale.situacaoLabel}
            </Badge>
          </div>
        )}
        {job.scheduledLabel && (
          <div className="fh-micro fh-tnum flex items-center gap-fh-1">
            <CalendarCheck size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>
              <span className="sr-only">Sessão em </span>
              {job.scheduledLabel}
            </span>
          </div>
        )}
      </div>

      <Cell label="Região">{job.bodyRegion || '—'}</Cell>

      <Cell label="Descrição">
        {/* Sessão colada na descrição, sem coluna própria: a maioria dos jobs
            é sessão única e uma coluna quase sempre vazia custaria largura. */}
        {job.sessionLabel && (
          <span className="fh-tnum whitespace-nowrap">
            <span className="sr-only">Sessão </span>
            {job.sessionLabel} ·{' '}
          </span>
        )}
        {job.description}
      </Cell>

      <Cell label="Orçado">
        <span className="fh-tnum">{job.quotedPriceLabel}</span>
      </Cell>

      <Cell label="Idade">
        <span className="fh-micro">{job.ageLabel}</span>
      </Cell>

      <Cell label="Status">
        <Select
          aria-label="Status do job"
          value={status}
          disabled={saving}
          onChange={(e) => setStatus(e.target.value as JobOutcome)}
          options={JOB_OUTCOME_OPTIONS}
        />
      </Cell>

      {/* Mesmo Input nos dois modos, só troca o valor e o rótulo: a linha não
          muda de altura quando o Julio escolhe "Sinal perdido". No desktop o
          cabeçalho da coluna segue "Preço final", então o prefixo vira "Sinal"
          para o valor nunca ser lido como preço. */}
      <Cell label={depositMode ? 'Sinal' : 'Preço final'}>
        <Input
          aria-label={depositMode ? 'Sinal' : 'Preço final'}
          type="text"
          inputMode="decimal"
          prefix={depositMode ? 'Sinal' : 'R$'}
          value={depositMode ? deposit : finalPrice}
          disabled={saving}
          placeholder="—"
          onChange={(e) => {
            if (depositMode) setDeposit(e.target.value)
            else setFinalPrice(e.target.value)
          }}
        />
      </Cell>

      {(dirty || error) && (
        <div className="md:col-span-7 flex items-center justify-end gap-fh-4 pt-fh-2">
          {error && (
            <span className="fh-error" role="alert">
              {error}
            </span>
          )}
          {dirty && (
            <Button size="sm" onClick={handleSave} loading={saving}>
              {saving ? 'Salvando…' : 'Salvar'}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * Célula com rótulo que só aparece no mobile (md:hidden). No desktop os
 * cabeçalhos da tabela dão o contexto; no mobile cada campo precisa do seu.
 */
function Cell({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="min-w-0 flex justify-between items-center gap-fh-3 md:block">
      <span className="fh-eyebrow md:hidden">{label}</span>
      <span className="min-w-0 text-right md:text-left">{children}</span>
    </div>
  )
}
