'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Plus } from 'lucide-react'
import { createJob, type CreateJobInput } from '@/app/actions/admin-jobs'
import { Button, Checkbox, Input, RadioGroup, Select, Textarea } from '@/components/ui'
import {
  NO_PARENT,
  SESSION_FORM_OFF,
  sessionFromForm,
  type SessionFormState,
  type SessionHeadOption,
} from '@/lib/domain/job-session'
import {
  VALE_PRESENTEADO_MAX,
  VALE_VALIDADE_PADRAO,
  VALE_VALORES_SUGERIDOS,
  isDateKey,
} from '@/lib/domain/job-vale'
import { formatBRL } from '@/lib/format'

/**
 * Criação manual de job (#4d) — o cliente que chegou pelo WhatsApp, pela
 * indicação ou pela porta da rua, sem passar pelo formulário público.
 *
 * Não há dropdown de status aqui, de propósito: status é consequência, não
 * opinião. O job nasce "A orçar"; marcar "sessão já combinada" (só habilitado
 * com data preenchida) faz nascer "Confirmado". Depois disso quem move status é
 * o Funil, como em qualquer job — este formulário não é um segundo editor.
 *
 * Vale-presente (item 4) é a exceção que confirma a regra: vale vendido e pago
 * nasce "Confirmado" sem data, e por isso o checkbox esconde data, orçado,
 * sinal e sessão — o valor do vale vira o orçado, a data é do presenteado.
 *
 * Fecha em Esc como qualquer painel do admin. Ao salvar, o `revalidatePath` do
 * server re-renderiza a ficha: o job aparece em "Jobs ativos" sem que este
 * componente precise saber montar uma linha.
 */

type NumParse = { ok: true; value: number | null } | { ok: false }

function parseNum(raw: string, positive: boolean): NumParse {
  const t = raw.trim()
  if (t === '') return { ok: true, value: null }
  const n = Number(t.replace(',', '.'))
  if (Number.isNaN(n)) return { ok: false }
  if (positive ? n <= 0 : n < 0) return { ok: false }
  return { ok: true, value: n }
}

/**
 * Artista: o valor gravado é string livre em lowercase (guest de temporada não
 * vira enum no banco). A UI não é livre à toa — Select com os dois nomes da
 * casa + "Outro", que abre um campo de texto. Escolher é o caminho de 99% dos
 * jobs; digitar é a exceção, e fica visivelmente como exceção.
 */
type ArtistChoice = 'julio' | 'lethicia' | 'outro'

const ARTIST_OPTIONS: Array<{ value: ArtistChoice; label: string }> = [
  { value: 'julio', label: 'Julio' },
  { value: 'lethicia', label: 'Lethicia' },
  { value: 'outro', label: 'Outro' },
]

const EMPTY = {
  description: '',
  bodyRegion: '',
  style: '',
  sizeCm: '',
  quotedPrice: '',
  depositAmount: '',
  scheduledAt: '',
  sessionAgreed: false,
  // Defaults do estúdio: o job comum é tatuagem do Julio. Diferente disso, o
  // Julio troca em dois toques — mas nunca precisa preencher o caso comum.
  serviceType: 'tattoo' as 'tattoo' | 'piercing',
  artistChoice: 'julio' as ArtistChoice,
  artistOther: '',
  session: SESSION_FORM_OFF,
  vale: false,
  valeValor: '',
  valeValidade: VALE_VALIDADE_PADRAO,
  valePresenteado: '',
}

export function NewJob({
  personId,
  sessionHeads,
  defaultOpen = false,
}: {
  personId: string
  /** Jobs da pessoa que podem ser sessão 1 de um projeto (vem da ficha). */
  sessionHeads: SessionHeadOption[]
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()

  const panelRef = useRef<HTMLDivElement | null>(null)

  // Aberto por atalho (?novo_job=1 vindo de Cadastros): rola até o formulário,
  // senão o Julio cai numa ficha longa sem sinal de que algo abriu.
  useEffect(() => {
    if (defaultOpen) {
      panelRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [defaultOpen])

  function set<K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function close() {
    if (saving) return
    setOpen(false)
    setForm(EMPTY)
    setError(null)
  }

  function handleCreate() {
    if (saving) return
    setError(null)

    const size = parseNum(form.sizeCm, true)
    if (!size.ok) return setError('Tamanho inválido (deve ser maior que zero).')

    // "Outro" sem nome não vira job: o server aplica a mesma regra (artist
    // não-vazio), mas o erro é melhor aqui, ao lado do campo.
    const artist =
      form.artistChoice === 'outro'
        ? form.artistOther.trim().toLowerCase()
        : form.artistChoice
    if (!artist) return setError('Informe quem vai executar o job.')

    if (form.vale) {
      // Vale: só os campos que a action aceita junto com ele. Preço, sinal,
      // data e sessão nem saem daqui (a action recusaria).
      const valor = parseNum(form.valeValor, true)
      if (!valor.ok || valor.value === null) {
        return setError('O valor do vale tem que ser maior que zero.')
      }
      const presenteado = form.valePresenteado.trim()
      if (!presenteado) return setError('Informa para quem é o vale.')
      if (!isDateKey(form.valeValidade)) return setError('Validade do vale inválida.')

      return submit({
        personId,
        description: form.description,
        bodyRegion: form.bodyRegion,
        style: form.style,
        sizeCm: size.value,
        serviceType: form.serviceType,
        artist,
        vale: { valor: valor.value, validade: form.valeValidade, presenteado },
      })
    }

    const price = parseNum(form.quotedPrice, false)
    if (!price.ok) return setError('Preço orçado inválido.')

    const deposit = parseNum(form.depositAmount, false)
    if (!deposit.ok) return setError('Valor do sinal inválido.')

    let session: CreateJobInput['session']
    if (form.session.enabled) {
      const s = sessionFromForm(form.session)
      if (!s.ok) return setError(s.error)
      session = s.value
    }

    const payload: CreateJobInput = {
      personId,
      description: form.description,
      bodyRegion: form.bodyRegion,
      style: form.style,
      sizeCm: size.value,
      quotedPrice: price.value,
      depositAmount: deposit.value,
      scheduledAt: form.scheduledAt.trim() === '' ? null : form.scheduledAt,
      // Sem data não há sessão combinada — o server aplica a mesma regra.
      sessionAgreed: form.scheduledAt.trim() !== '' && form.sessionAgreed,
      serviceType: form.serviceType,
      artist,
      ...(session ? { session } : {}),
    }

    submit(payload)
  }

  function submit(payload: CreateJobInput) {
    startSaving(async () => {
      const res = await createJob(payload)
      if (res.status === 'ok') {
        setOpen(false)
        setForm(EMPTY)
        setError(null)
      } else {
        setError(
          res.status === 'invalid' ? res.reason : 'Não deu pra criar. Tenta de novo.'
        )
      }
    })
  }

  if (!open) {
    return (
      <div className="mb-fh-3">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setOpen(true)}
          icon={<Plus size={18} strokeWidth={1.5} />}
        >
          Novo job
        </Button>
      </div>
    )
  }

  const hasDate = form.scheduledAt.trim() !== ''

  return (
    <div
      ref={panelRef}
      className="mb-fh-4 flex flex-col gap-fh-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
    >
      <Textarea
        label="Descrição"
        rows={3}
        placeholder="O que o cliente pediu"
        value={form.description}
        disabled={saving}
        maxLength={2000}
        autoFocus
        onChange={(e) => set('description', e.target.value)}
      />

      {/* Tipo e artista logo depois da descrição, antes dos detalhes físicos:
          respondem "o que é" e "de quem é" — e é à luz deles que região,
          tamanho e estilo se leem. Empilhados (não no grid de 2 colunas) porque
          em 390px um RadioGroup e um Select lado a lado ficam ilegíveis. */}
      <RadioGroup
        legend="Tipo"
        name="service-type"
        value={form.serviceType}
        disabled={saving}
        onChange={(v) => set('serviceType', v === 'piercing' ? 'piercing' : 'tattoo')}
        options={[
          { value: 'tattoo', label: 'Tatuagem' },
          { value: 'piercing', label: 'Piercing' },
        ]}
      />

      <Select
        label="Artista"
        value={form.artistChoice}
        disabled={saving}
        options={ARTIST_OPTIONS}
        onChange={(e) => set('artistChoice', e.target.value as ArtistChoice)}
      />

      {form.artistChoice === 'outro' && (
        <Input
          label="Nome do artista"
          type="text"
          placeholder="Quem vai executar"
          maxLength={60}
          helperText="Guest, parceria — fica gravado em minúsculas."
          value={form.artistOther}
          disabled={saving}
          autoFocus
          onChange={(e) => set('artistOther', e.target.value)}
        />
      )}

      {!form.vale && (
        <SessionFields
          value={form.session}
          heads={sessionHeads}
          disabled={saving}
          onChange={(v) => set('session', v)}
        />
      )}

      <Checkbox
        label="Vale-presente"
        description={
          form.vale
            ? 'Vale pago entra como confirmado, sem data. Quando o presenteado marcar, é só pôr a data no job.'
            : undefined
        }
        checked={form.vale}
        disabled={saving}
        onChange={(e) => set('vale', e.target.checked)}
      />

      {form.vale && (
        <ValeFields
          valor={form.valeValor}
          validade={form.valeValidade}
          presenteado={form.valePresenteado}
          disabled={saving}
          onValor={(v) => set('valeValor', v)}
          onValidade={(v) => set('valeValidade', v)}
          onPresenteado={(v) => set('valePresenteado', v)}
        />
      )}

      <div className="grid grid-cols-2 gap-fh-4">
        <Input
          label="Região do corpo"
          type="text"
          placeholder="—"
          maxLength={200}
          value={form.bodyRegion}
          disabled={saving}
          onChange={(e) => set('bodyRegion', e.target.value)}
        />
        <Input
          label="Tamanho"
          suffix="cm"
          type="text"
          inputMode="decimal"
          placeholder="—"
          value={form.sizeCm}
          disabled={saving}
          onChange={(e) => set('sizeCm', e.target.value)}
        />
      </div>

      <Input
        label="Estilo"
        type="text"
        placeholder="—"
        maxLength={100}
        value={form.style}
        disabled={saving}
        onChange={(e) => set('style', e.target.value)}
      />

      {/* Orçado e sinal lado a lado: são os dois valores que o Julio combina
          na conversa. O Estilo subiu para linha própria para abrir o par.
          Vale esconde os dois, a data e o "já combinada": nada disso existe
          na venda de um vale. */}
      {!form.vale && (
        <>
          <div className="grid grid-cols-2 gap-fh-4">
            <Input
              label="Preço orçado"
              prefix="R$"
              type="text"
              inputMode="decimal"
              placeholder="—"
              value={form.quotedPrice}
              disabled={saving}
              onChange={(e) => set('quotedPrice', e.target.value)}
            />
            <Input
              label="Sinal"
              prefix="R$"
              type="text"
              inputMode="decimal"
              placeholder="—"
              helperText="Se o cliente já pagou sinal."
              value={form.depositAmount}
              disabled={saving}
              onChange={(e) => set('depositAmount', e.target.value)}
            />
          </div>

          <Input
            label="Data da sessão"
            type="datetime-local"
            optionalText="opcional"
            helperText="Horário de Brasília. Sem data, o job fica esperando agendamento."
            value={form.scheduledAt}
            disabled={saving}
            onChange={(e) => set('scheduledAt', e.target.value)}
          />

          {/* O status nasce daqui, não de um dropdown: com data + confirmação o job
              nasce "Confirmado"; sem uma das duas, "A orçar". */}
          <Checkbox
            label="Sessão já combinada com o cliente"
            description={
              hasDate
                ? 'O job nasce "Confirmado" em vez de "A orçar".'
                : 'Preenche a data da sessão para marcar isto.'
            }
            checked={hasDate && form.sessionAgreed}
            disabled={saving || !hasDate}
            onChange={(e) => set('sessionAgreed', e.target.checked)}
          />
        </>
      )}

      <div className="flex items-center justify-end gap-fh-3">
        {error && (
          <span className="fh-error" role="alert">
            {error}
          </span>
        )}
        <Button variant="tertiary" size="sm" onClick={close} disabled={saving}>
          Cancelar
        </Button>
        <Button size="sm" onClick={handleCreate} loading={saving}>
          {saving ? 'Criando…' : 'Criar job'}
        </Button>
      </div>
    </div>
  )
}

/**
 * Campos do vale-presente no Novo job. Sugestões da campanha como escolha
 * rápida (preenchem o campo, que segue livre). Em 390px: valor e validade lado
 * a lado, "Para quem é" em linha própria.
 */
function ValeFields({
  valor,
  validade,
  presenteado,
  disabled,
  onValor,
  onValidade,
  onPresenteado,
}: {
  valor: string
  validade: string
  presenteado: string
  disabled?: boolean
  onValor: (v: string) => void
  onValidade: (v: string) => void
  onPresenteado: (v: string) => void
}) {
  const current = Number(valor.trim().replace(',', '.'))
  return (
    <>
      {/* `primary` é um por tela (o "Criar job"): a sugestão escolhida vira
          secondary, as outras tertiary. */}
      <div className="flex flex-wrap gap-fh-2" role="group" aria-label="Valores sugeridos">
        {VALE_VALORES_SUGERIDOS.map((v) => (
          <Button
            key={v}
            size="sm"
            variant={current === v ? 'secondary' : 'tertiary'}
            disabled={disabled}
            aria-pressed={current === v}
            onClick={() => onValor(String(v))}
          >
            {formatBRL(v)}
          </Button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-fh-4">
        <Input
          label="Valor do vale"
          prefix="R$"
          type="text"
          inputMode="decimal"
          placeholder="—"
          required
          value={valor}
          disabled={disabled}
          onChange={(e) => onValor(e.target.value)}
        />
        <Input
          label="Válido até"
          type="date"
          required
          value={validade}
          disabled={disabled}
          onChange={(e) => onValidade(e.target.value)}
        />
      </div>

      <Input
        label="Para quem é"
        type="text"
        placeholder="Nome de quem vai usar"
        required
        maxLength={VALE_PRESENTEADO_MAX}
        value={presenteado}
        disabled={disabled}
        onChange={(e) => onPresenteado(e.target.value)}
      />
    </>
  )
}

/**
 * "Mais de uma sessão" (CRM dez/2026, item 2). Controlado: o mesmo bloco serve
 * o Novo job e o detalhe do job, cada um com seu estado e seu Salvar. Não sabe
 * gravar nada — `sessionFromForm` lê o estado, a action decide.
 *
 * X e Y lado a lado no grid de 2 colunas (cabem em 390px); "Continuação de"
 * em linha própria, porque o rótulo do candidato é descrição + data.
 */
export function SessionFields({
  value,
  heads,
  disabled,
  onChange,
}: {
  value: SessionFormState
  heads: SessionHeadOption[]
  disabled?: boolean
  onChange: (next: SessionFormState) => void
}) {
  const n = Number(value.number.trim())
  const isContinuation = Number.isInteger(n) && n >= 2

  function withParent(next: SessionFormState, parentId: string): SessionFormState {
    // Escolher o pai traz o Y da cabeça — continua editável, e a action
    // grava o que ficar aqui na cabeça.
    const head = heads.find((h) => h.id === parentId)
    return {
      ...next,
      parentId,
      total: head ? (head.sessionTotal == null ? '' : String(head.sessionTotal)) : next.total,
    }
  }

  function setNumber(raw: string) {
    const next = { ...value, number: raw }
    const k = Number(raw.trim())
    // Um candidato só: pré-seleciona — é quase sempre a resposta.
    if (Number.isInteger(k) && k >= 2 && value.parentId === '' && heads.length === 1) {
      return onChange(withParent(next, heads[0].id))
    }
    onChange(next)
  }

  return (
    <>
      <Checkbox
        label="Mais de uma sessão"
        checked={value.enabled}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
      />

      {value.enabled && (
        <>
          <div className="grid grid-cols-2 gap-fh-4">
            <Input
              label="Sessão"
              type="text"
              inputMode="numeric"
              value={value.number}
              disabled={disabled}
              onChange={(e) => setNumber(e.target.value)}
            />
            <Input
              label="de"
              type="text"
              inputMode="numeric"
              placeholder="—"
              helperText="Deixa vazio se o total ainda está em aberto."
              value={value.total}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, total: e.target.value })}
            />
          </div>

          {isContinuation && (
            <Select
              label="Continuação de"
              placeholder="Escolhe a sessão 1"
              value={value.parentId}
              disabled={disabled}
              options={[
                ...heads.map((h) => ({ value: h.id, label: h.label })),
                { value: NO_PARENT, label: 'Sessão anterior não está no CRM' },
              ]}
              onChange={(e) => onChange(withParent(value, e.target.value))}
            />
          )}
        </>
      )}
    </>
  )
}
