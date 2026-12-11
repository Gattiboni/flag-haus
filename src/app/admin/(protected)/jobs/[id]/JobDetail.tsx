'use client'

import { useState, useTransition } from 'react'
import { updateJob, type UpdateJobInput } from '@/app/actions/admin-jobs'
import type { JobStatus } from '@/lib/domain/job-status'
import {
  DEPOSIT_LOST,
  JOB_OUTCOME_OPTIONS,
  outcomeFromJob,
  outcomeToJob,
  type JobOutcome,
} from '@/lib/domain/job-outcome'
import { Badge, Button, Input, Select, Textarea } from '@/components/ui'
import {
  sessionFormKey,
  sessionFromForm,
  type SessionFormState,
  type SessionHeadOption,
} from '@/lib/domain/job-session'
import {
  VALE_PRESENTEADO_MAX,
  isDateKey,
  valeValidadeLabel,
  valeValidadeSituacao,
} from '@/lib/domain/job-vale'
// Mesmo bloco do Novo job: um formulário de sessão só, para os dois lugares.
import { SessionFields } from '../../people/[id]/NewJob'

/**
 * Bloco editável do detalhe do job (#4c §4). Mesmo padrão da fila (#4b): estado
 * de baseline por campo, botão Salvar só aparece quando algo mudou, salva tudo
 * numa chamada. O servidor decide carimbos e auditoria.
 */

/**
 * Vale-presente (item 4) como o formulário o edita: texto cru dos inputs.
 * `today` vem do server ("YYYY-MM-DD" em São Paulo) para a situação da
 * validade não depender do relógio do navegador nem divergir na hidratação.
 */
export type ValeEditable = {
  valor: string
  validade: string
  presenteado: string
  today: string
}

export type JobEditable = {
  status: JobStatus
  /** Com `status` cancelled, vira "Sinal perdido" no seletor. */
  depositKept: boolean
  quotedPrice: number | null
  finalPrice: number | null
  depositAmount: number | null
  bodyRegion: string | null
  description: string | null
  style: string | null
  sizeCm: number | null
  /** "YYYY-MM-DDTHH:mm" no relógio de São Paulo; '' quando não há data. */
  scheduledAt: string
  /** Sessão X de Y. Para filha, `total` já vem com o Y da cabeça. */
  session: SessionFormState
  /** Só em job que já é vale; null para job comum (o bloco nem aparece). */
  vale: ValeEditable | null
}

function numToStr(n: number | null): string {
  return n === null ? '' : String(n)
}
function strToNull(s: string | null): string {
  return s ?? ''
}

type NumParse = { ok: true; value: number | null } | { ok: false }
function parseNum(raw: string, positive: boolean): NumParse {
  const t = raw.trim()
  if (t === '') return { ok: true, value: null }
  const n = Number(t.replace(',', '.'))
  if (Number.isNaN(n)) return { ok: false }
  if (positive ? n <= 0 : n < 0) return { ok: false }
  return { ok: true, value: n }
}

export function JobDetail({
  jobId,
  initial,
  sessionHeads,
}: {
  jobId: string
  initial: JobEditable
  /** Jobs da mesma pessoa que podem ser sessão 1 (sem este). */
  sessionHeads: SessionHeadOption[]
}) {
  const initialOutcome = outcomeFromJob(initial.status, initial.depositKept)
  const [outcome, setOutcome] = useState<JobOutcome>(initialOutcome)
  const [quotedPrice, setQuotedPrice] = useState(numToStr(initial.quotedPrice))
  const [finalPrice, setFinalPrice] = useState(numToStr(initial.finalPrice))
  const [depositAmount, setDepositAmount] = useState(numToStr(initial.depositAmount))
  const [bodyRegion, setBodyRegion] = useState(strToNull(initial.bodyRegion))
  const [description, setDescription] = useState(strToNull(initial.description))
  const [style, setStyle] = useState(strToNull(initial.style))
  const [sizeCm, setSizeCm] = useState(numToStr(initial.sizeCm))
  const [scheduledAt, setScheduledAt] = useState(initial.scheduledAt)
  const [session, setSession] = useState(initial.session)
  const [valeValor, setValeValor] = useState(initial.vale?.valor ?? '')
  const [valeValidade, setValeValidade] = useState(initial.vale?.validade ?? '')
  const [valePresenteado, setValePresenteado] = useState(initial.vale?.presenteado ?? '')
  const isVale = initial.vale !== null

  // Baseline = último valor salvo. Após salvar, vira o novo atual.
  const [base, setBase] = useState({
    outcome: initialOutcome,
    quotedPrice: numToStr(initial.quotedPrice),
    finalPrice: numToStr(initial.finalPrice),
    depositAmount: numToStr(initial.depositAmount),
    bodyRegion: strToNull(initial.bodyRegion),
    description: strToNull(initial.description),
    style: strToNull(initial.style),
    sizeCm: numToStr(initial.sizeCm),
    scheduledAt: initial.scheduledAt,
    session: initial.session,
    valeValor: initial.vale?.valor ?? '',
    valeValidade: initial.vale?.validade ?? '',
    valePresenteado: initial.vale?.presenteado ?? '',
  })

  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()

  const dirty =
    outcome !== base.outcome ||
    quotedPrice.trim() !== base.quotedPrice.trim() ||
    finalPrice.trim() !== base.finalPrice.trim() ||
    depositAmount.trim() !== base.depositAmount.trim() ||
    bodyRegion.trim() !== base.bodyRegion.trim() ||
    description.trim() !== base.description.trim() ||
    style.trim() !== base.style.trim() ||
    sizeCm.trim() !== base.sizeCm.trim() ||
    scheduledAt !== base.scheduledAt ||
    sessionFormKey(session) !== sessionFormKey(base.session) ||
    (isVale &&
      (valeValor.trim() !== base.valeValor.trim() ||
        valeValidade !== base.valeValidade ||
        valePresenteado.trim() !== base.valePresenteado.trim()))

  function handleSave() {
    if (!dirty || saving) return
    setError(null)

    const payload: UpdateJobInput = { jobId }

    // A escolha de tela vira colunas reais aqui; a chave de "Sinal perdido"
    // não sai deste componente.
    if (outcome !== base.outcome) {
      const next = outcomeToJob(outcome)
      if (next.status !== outcomeToJob(base.outcome).status) payload.status = next.status
      if (outcome === DEPOSIT_LOST) payload.depositKept = true
      // Saindo de sinal perdido: false explícito (inclusive para Cancelado,
      // onde o status não muda e a action não limparia a marca sozinha).
      else if (base.outcome === DEPOSIT_LOST) payload.depositKept = false
    }
    // Mesma chamada que status e preço: remarcar e dar baixa é um Salvar só.
    if (scheduledAt !== base.scheduledAt) payload.scheduledAt = scheduledAt || null

    if (quotedPrice.trim() !== base.quotedPrice.trim()) {
      const p = parseNum(quotedPrice, false)
      if (!p.ok) return setError('Preço orçado inválido.')
      payload.quotedPrice = p.value
    }
    if (finalPrice.trim() !== base.finalPrice.trim()) {
      const p = parseNum(finalPrice, false)
      if (!p.ok) return setError('Preço final inválido.')
      payload.finalPrice = p.value
    }
    if (depositAmount.trim() !== base.depositAmount.trim()) {
      const p = parseNum(depositAmount, false)
      if (!p.ok) return setError('Valor do sinal inválido.')
      payload.depositAmount = p.value
    }
    if (outcome === DEPOSIT_LOST) {
      const p = parseNum(depositAmount, false)
      if (!p.ok || p.value === null || p.value <= 0) return setError('Informa o valor do sinal.')
    }
    if (sizeCm.trim() !== base.sizeCm.trim()) {
      const p = parseNum(sizeCm, true)
      if (!p.ok) return setError('Tamanho inválido (deve ser maior que zero).')
      payload.sizeCm = p.value
    }
    if (bodyRegion.trim() !== base.bodyRegion.trim()) payload.bodyRegion = bodyRegion
    if (description.trim() !== base.description.trim()) payload.description = description
    if (style.trim() !== base.style.trim()) payload.style = style

    // Sessão vai inteira quando qualquer parte dela mudou: a action precisa de
    // X, Y e pai juntos para validar e rotear o Y para a cabeça.
    if (sessionFormKey(session) !== sessionFormKey(base.session)) {
      if (!session.enabled) {
        payload.session = null
      } else {
        const s = sessionFromForm(session)
        if (!s.ok) return setError(s.error)
        payload.session = s.value
      }
    }

    // Vale: só as chaves que mudaram. Mexer no valor não toca orçado nem
    // final — a action também não.
    if (isVale) {
      const vale: NonNullable<UpdateJobInput['vale']> = {}
      if (valeValor.trim() !== base.valeValor.trim()) {
        const p = parseNum(valeValor, true)
        if (!p.ok || p.value === null) return setError('O valor do vale tem que ser maior que zero.')
        vale.valor = p.value
      }
      if (valeValidade !== base.valeValidade) {
        if (!isDateKey(valeValidade)) return setError('Validade do vale inválida.')
        vale.validade = valeValidade
      }
      if (valePresenteado.trim() !== base.valePresenteado.trim()) {
        if (!valePresenteado.trim()) return setError('Informa para quem é o vale.')
        vale.presenteado = valePresenteado
      }
      if (Object.keys(vale).length > 0) payload.vale = vale
    }

    startSaving(async () => {
      const res = await updateJob(payload)
      if (res.status === 'ok') {
        setBase({
          outcome,
          quotedPrice: quotedPrice.trim(),
          finalPrice: finalPrice.trim(),
          depositAmount: depositAmount.trim(),
          bodyRegion: bodyRegion.trim(),
          description: description.trim(),
          style: style.trim(),
          sizeCm: sizeCm.trim(),
          scheduledAt,
          session,
          valeValor: valeValor.trim(),
          valeValidade,
          valePresenteado: valePresenteado.trim(),
        })
        setError(null)
      } else {
        setError(
          res.status === 'invalid'
            ? res.reason
            : 'Não deu pra salvar. Tenta de novo.'
        )
      }
    })
  }

  return (
    <div className="flex flex-col gap-fh-4">
      <Select
        label="Status"
        value={outcome}
        disabled={saving}
        onChange={(e) => setOutcome(e.target.value as JobOutcome)}
        options={JOB_OUTCOME_OPTIONS}
      />

      {isVale && (
        <ValeBlock
          valor={valeValor}
          validade={valeValidade}
          presenteado={valePresenteado}
          today={initial.vale?.today ?? ''}
          hasDate={scheduledAt !== ''}
          disabled={saving}
          onValor={setValeValor}
          onValidade={setValeValidade}
          onPresenteado={setValePresenteado}
        />
      )}

      <Input
        label="Data da sessão"
        type="datetime-local"
        helperText="Horário de Brasília."
        value={scheduledAt}
        disabled={saving}
        onChange={(e) => setScheduledAt(e.target.value)}
      />

      <SessionFields
        value={session}
        heads={sessionHeads}
        disabled={saving}
        onChange={setSession}
      />

      <div className="grid grid-cols-2 gap-fh-4">
        <Input
          label="Orçado"
          prefix="R$"
          type="text"
          inputMode="decimal"
          placeholder="—"
          value={quotedPrice}
          disabled={saving}
          onChange={(e) => setQuotedPrice(e.target.value)}
        />
        <Input
          label="Final"
          prefix="R$"
          type="text"
          inputMode="decimal"
          placeholder="—"
          value={finalPrice}
          disabled={saving}
          onChange={(e) => setFinalPrice(e.target.value)}
        />
      </div>

      {/* Sinal sempre visível, não só no "Sinal perdido": é lançado em qualquer
          job. Em executado é só informativo — o Final já é o total pago, e
          nada aqui soma os dois. */}
      <div className="grid grid-cols-2 gap-fh-4">
        <Input
          label="Sinal"
          prefix="R$"
          type="text"
          inputMode="decimal"
          placeholder="—"
          value={depositAmount}
          disabled={saving}
          onChange={(e) => setDepositAmount(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 gap-fh-4">
        <Input
          label="Região do corpo"
          type="text"
          placeholder="—"
          value={bodyRegion}
          disabled={saving}
          onChange={(e) => setBodyRegion(e.target.value)}
        />
        <Input
          label="Tamanho"
          suffix="cm"
          type="text"
          inputMode="decimal"
          placeholder="—"
          value={sizeCm}
          disabled={saving}
          onChange={(e) => setSizeCm(e.target.value)}
        />
      </div>

      <Input
        label="Estilo"
        type="text"
        placeholder="—"
        value={style}
        disabled={saving}
        onChange={(e) => setStyle(e.target.value)}
      />

      <Textarea
        label="Descrição"
        rows={3}
        value={description}
        disabled={saving}
        onChange={(e) => setDescription(e.target.value)}
      />

      {(dirty || error) && (
        <div className="flex items-center justify-end gap-fh-3">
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
    </div>
  )
}

/**
 * Bloco "Vale-presente" do detalhe. Mesmo Salvar do resto do job. A situação
 * da validade fica no helper do campo; sem data de sessão, o vale está em
 * "Vales em aberto" no Funil — pôr a data é o que o tira de lá.
 */
function ValeBlock({
  valor,
  validade,
  presenteado,
  today,
  hasDate,
  disabled,
  onValor,
  onValidade,
  onPresenteado,
}: {
  valor: string
  validade: string
  presenteado: string
  today: string
  hasDate: boolean
  disabled?: boolean
  onValor: (v: string) => void
  onValidade: (v: string) => void
  onPresenteado: (v: string) => void
}) {
  const situacao = valeValidadeSituacao(validade, today || undefined)
  return (
    <div className="flex flex-col gap-fh-4 border-y border-fh-subtle py-fh-4">
      <div>
        <h3 className="fh-eyebrow">Vale-presente</h3>
        <p className="fh-micro">
          {hasDate
            ? 'Com data de sessão: segue o fluxo normal do job.'
            : 'Sem data: está em "Vales em aberto". Pôr a data da sessão tira daí.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-fh-4">
        <Input
          label="Valor do vale"
          prefix="R$"
          type="text"
          inputMode="decimal"
          placeholder="—"
          value={valor}
          disabled={disabled}
          onChange={(e) => onValor(e.target.value)}
        />
        <Input
          label="Válido até"
          type="date"
          value={validade}
          disabled={disabled}
          helperText={
            situacao ? (
              <Badge variant={situacao.vencido ? 'critical' : 'warning'}>
                {valeValidadeLabel(situacao)}
              </Badge>
            ) : undefined
          }
          onChange={(e) => onValidade(e.target.value)}
        />
      </div>

      <Input
        label="Para quem é"
        type="text"
        placeholder="Nome de quem vai usar"
        maxLength={VALE_PRESENTEADO_MAX}
        value={presenteado}
        disabled={disabled}
        onChange={(e) => onPresenteado(e.target.value)}
      />
    </div>
  )
}
