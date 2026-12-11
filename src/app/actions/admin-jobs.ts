'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireOperator } from '@/lib/auth/gate'
import { createAdminClient } from '@/lib/supabase/admin'
import { JOB_STATUSES } from '@/lib/domain/job-status'
import { canBeSessionHead } from '@/lib/domain/job-session'
import { VALE_PRESENTEADO_MAX, isDateKey, isVale } from '@/lib/domain/job-vale'
import { CADASTROS_PATH } from '@/app/admin/_ui/cadastros'

/**
 * Texto opcional com trim + limite de tamanho. Vazio (após trim) vira null:
 * limpar o campo apaga o valor no banco (colunas são nullable). O client pode
 * mandar a string atual do input; o server é quem normaliza.
 */
function optionalText(max: number) {
  return z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length <= max, { message: `Máximo ${max} caracteres.` })
    .transform((s) => (s === '' ? null : s))
    .nullable()
    .optional()
}

/**
 * Sessão do job (CRM dez/2026, item 2). Mesma forma em `createJob` e
 * `updateJob`: ausente não mexe; `null` (só no update) desmarca; objeto marca.
 * `total` é o Y do projeto e mora só na cabeça — se o job é filha, a action
 * roteia o valor para a cabeça. `parentJobId` nulo com `number` ≥ 2 é a
 * sessão anterior que nunca entrou no CRM: o job vira cabeça órfã.
 */
const sessionSchema = z.object({
  number: z.number().int().min(1),
  total: z.number().int().min(1).nullable(),
  parentJobId: z.string().uuid().nullable(),
})

/**
 * Campos do vale-presente (CRM dez/2026, item 4). Contrato em
 * `lib/domain/job-vale.ts`; aqui só a validação de entrada.
 */
const valeValorSchema = z.number().positive({ message: 'O valor do vale tem que ser maior que zero.' })
const valeValidadeSchema = z
  .string()
  .refine((s) => isDateKey(s), { message: 'Validade do vale inválida.' })
const valePresenteadoSchema = z
  .string()
  .transform((s) => s.trim())
  .refine((s) => s.length >= 1, { message: 'Informa para quem é o vale.' })
  .refine((s) => s.length <= VALE_PRESENTEADO_MAX, {
    message: `Nome de quem vai usar o vale: máximo ${VALE_PRESENTEADO_MAX} caracteres.`,
  })

const updateJobSchema = z
  .object({
    jobId: z.string().uuid(),
    status: z.enum(JOB_STATUSES).optional(),
    // vazio (null) é válido em todos os preços: o Julio pode apagar.
    quotedPrice: z.number().nonnegative().nullable().optional(),
    finalPrice: z.number().nonnegative().nullable().optional(),
    bodyRegion: optionalText(200),
    description: optionalText(2000),
    style: optionalText(100),
    // size_cm > 0 (0 não faz sentido pra uma tatuagem).
    sizeCm: z.number().positive().nullable().optional(),
    /**
     * Data da sessão, relógio de parede de São Paulo (mesmo formato do
     * `createJob`). `null` limpa a data; ausente não mexe.
     */
    scheduledAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, { message: 'Data da sessão inválida.' })
      .nullable()
      .optional(),
    session: sessionSchema.nullable().optional(),
    /** Sinal pago. `null` apaga. Só colunas reais: "Sinal perdido" é da tela. */
    depositAmount: z.number().nonnegative().nullable().optional(),
    /** Sinal ficou com o estúdio. Só vale com o job cancelado e sinal > 0. */
    depositKept: z.boolean().optional(),
    /**
     * Edição do vale-presente. Só em job que já é vale; cada chave ausente
     * não mexe. Não marca nem desmarca: essa porta não existe.
     */
    vale: z
      .object({
        valor: valeValorSchema.optional(),
        validade: valeValidadeSchema.optional(),
        presenteado: valePresenteadoSchema.optional(),
      })
      .optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.vale !== undefined ||
      v.session !== undefined ||
      v.depositAmount !== undefined ||
      v.depositKept !== undefined ||
      v.scheduledAt !== undefined ||
      v.quotedPrice !== undefined ||
      v.finalPrice !== undefined ||
      v.bodyRegion !== undefined ||
      v.description !== undefined ||
      v.style !== undefined ||
      v.sizeCm !== undefined,
    { message: 'Nada para atualizar.' }
  )

export type UpdateJobInput = z.input<typeof updateJobSchema>

export type UpdateJobResult =
  | { status: 'ok' }
  | { status: 'invalid'; reason: string }
  | { status: 'error'; message: string }

/**
 * Origem de uma remarcação. Hoje só existe a edição manual no detalhe do job;
 * quando houver vínculo job ↔ `calendar_events`, a remarcação vinda do Google
 * entra aqui como `'calendar'`.
 */
const RESCHEDULE_SOURCE_MANUAL = 'manual'

/**
 * Entrada de `jobs.extra_data.reschedules`. O histórico mora no próprio job (e
 * não só no evento `admin.job_updated`) porque é gravado no MESMO update da
 * data: o insert do evento não é atômico com ele. A data original do job é
 * sempre `reschedules[0].from`.
 */
type RescheduleEntry = {
  from: string
  to: string | null
  at: string
  by: string
  source: typeof RESCHEDULE_SOURCE_MANUAL
}

/**
 * Edição do job — inline na fila (#4b) e no detalhe (#4c §4). Atualiza os campos
 * editáveis e, quando o status muda ou o preço orçado surge, carimba o timestamp
 * correspondente SE ele ainda for null (nunca sobrescreve um fato histórico já
 * registrado).
 *
 * O servidor decide os carimbos, não o cliente. E toda alteração vira uma linha
 * em `events` com o `actor_id` de quem editou (rastreabilidade de dado sensível
 * — recomendação ANPD).
 */
export async function updateJob(
  raw: UpdateJobInput
): Promise<UpdateJobResult> {
  // SEMPRE a primeira linha. Sem exceção.
  const { userId } = await requireOperator()

  const parsed = updateJobSchema.safeParse(raw)
  if (!parsed.success) {
    console.warn('[updateJob] invalid payload:', parsed.error.message)
    // Erro de campo do vale tem mensagem própria; o resto segue genérico.
    const valeIssue = parsed.error.issues.find((i) => i.path[0] === 'vale')
    return { status: 'invalid', reason: valeIssue?.message ?? 'Dados inválidos.' }
  }
  const {
    jobId,
    status,
    quotedPrice,
    finalPrice,
    bodyRegion,
    description,
    style,
    sizeCm,
    scheduledAt,
    session,
    depositAmount,
    depositKept,
    vale,
  } = parsed.data

  // undefined = não mexer; null = limpar; string = novo instante (ISO).
  let scheduledISO: string | null | undefined
  if (scheduledAt === null) {
    scheduledISO = null
  } else if (scheduledAt !== undefined) {
    scheduledISO = saoPauloToISO(scheduledAt)
    if (!scheduledISO) {
      return { status: 'invalid', reason: 'Data da sessão inválida.' }
    }
  }

  try {
    const admin = createAdminClient()

    // Lê o estado atual: precisa dos timestamps pra decidir o que carimbar sem
    // sobrescrever, e dos valores atuais pra evitar update fantasma.
    const { data: current, error: readErr } = await admin
      .from('jobs')
      .select(
        'id, person_id, status, quoted_price, final_price, body_region, description, style, size_cm, scheduled_at, extra_data, quoted_at, confirmed_at, executed_at, cancelled_at, updated_at, deleted_at, session_number, session_total, parent_job_id, deposit_amount, deposit_kept'
      )
      .eq('id', jobId)
      .maybeSingle()

    if (readErr) {
      console.error('[updateJob] read error:', readErr.message)
      return { status: 'error', message: readErr.message }
    }
    if (!current || current.deleted_at) {
      // Não existe ou está deletado: erro, nunca update silencioso.
      return { status: 'error', message: 'Job não encontrado.' }
    }

    // Vale: só edita o que já é vale. Recusa antes de qualquer escrita.
    if (vale !== undefined && !isVale(current.extra_data)) {
      return { status: 'invalid', reason: 'Este job não é um vale-presente.' }
    }

    // Sinal (item 3). Valida sobre o estado RESULTANTE, não sobre o payload: o
    // check `jobs_deposit_kept_valid` olha a linha inteira depois do UPDATE.
    const nextStatus = status ?? current.status
    const nextAmount =
      depositAmount !== undefined ? depositAmount : toNum(current.deposit_amount)
    let nextKept: boolean = depositKept ?? current.deposit_kept === true
    if (depositKept === true) {
      if (nextStatus !== 'cancelled') {
        return { status: 'invalid', reason: 'Sinal perdido só vale para job cancelado.' }
      }
      if (nextAmount === null || nextAmount <= 0) {
        return { status: 'invalid', reason: 'Informa o valor do sinal.' }
      }
    }
    // Reabrir um sinal perdido: a marca sai no mesmo UPDATE, mande o client
    // ou não — senão o banco recusa a linha.
    if (nextStatus !== 'cancelled' && depositKept === undefined) nextKept = false
    if (nextKept && (nextAmount === null || nextAmount <= 0)) {
      return {
        status: 'invalid',
        reason: 'Com sinal perdido, o valor do sinal não pode ficar vazio nem zero.',
      }
    }

    // Sessão: valida TUDO (leituras de pai, irmãs e filhas) antes de qualquer
    // escrita. A escrita na cabeça só acontece lá embaixo, depois que o resto
    // do update também passou pelas próprias recusas.
    let plan: SessionPlan | null = null
    if (session !== undefined) {
      const res = await planSession(admin, jobId, current.person_id, session)
      if (!res.ok) return res.result
      plan = res.plan
    }

    const now = new Date().toISOString()
    const update: Record<string, unknown> = {}
    const changed: Record<string, unknown> = {}
    const from: Record<string, unknown> = {}
    // `extra_data` pode ser tocado por mais de um bloco (remarcação, vale) no
    // mesmo UPDATE: cada um mescla sobre o que o anterior deixou.
    let nextExtra: Record<string, unknown> | null = null

    if (plan) {
      for (const col of SESSION_COLUMNS) {
        if (plan.self[col] !== (current[col] ?? null)) {
          update[col] = plan.self[col]
          changed[col] = plan.self[col]
          from[col] = current[col] ?? null
        }
      }
    }

    if (status !== undefined && status !== current.status) {
      update.status = status
      changed.status = status
      from.status = current.status

      // Carimbo por status, só se ainda null (§4).
      if (status === 'confirmed' && current.confirmed_at == null) {
        update.confirmed_at = now
      } else if (status === 'executed' && current.executed_at == null) {
        update.executed_at = now
      } else if (status === 'cancelled' && current.cancelled_at == null) {
        update.cancelled_at = now
      }
    }

    // Data da sessão. Não deriva carimbo nenhum: `executed_at` é a hora do
    // clique na transição, não a data em que a sessão aconteceu.
    if (scheduledISO !== undefined && !instantEq(scheduledISO, current.scheduled_at)) {
      const prevISO = toISOOrNull(current.scheduled_at)
      update.scheduled_at = scheduledISO
      changed.scheduled_at = scheduledISO
      from.scheduled_at = prevISO

      // Só é remarcação se já havia data. null → data é agendamento.
      if (prevISO !== null) {
        const extra: unknown = current.extra_data ?? {}
        if (!isPlainObject(extra)) {
          console.error('[updateJob] extra_data não é objeto; remarcação recusada:', jobId)
          return {
            status: 'error',
            message: 'O extra_data deste job está num formato inesperado. Nada foi salvo.',
          }
        }
        const prior = extra.reschedules
        if (prior !== undefined && !Array.isArray(prior)) {
          // Nunca sobrescrever um dado que não entendemos.
          console.error('[updateJob] extra_data.reschedules não é array; remarcação recusada:', jobId)
          return {
            status: 'error',
            message: 'O histórico de remarcações deste job está num formato inesperado. Nada foi salvo.',
          }
        }
        const entry: RescheduleEntry = {
          from: prevISO,
          to: scheduledISO,
          at: now,
          by: userId,
          source: RESCHEDULE_SOURCE_MANUAL,
        }
        // Objeto inteiro preservado: `submission_id` tem índice único e as
        // chaves de backfill são rastro de origem. Só `reschedules` muda.
        const history: unknown[] = Array.isArray(prior) ? prior : []
        nextExtra = { ...(nextExtra ?? extra), reschedules: [...history, entry] }
      }
    }

    // Vale-presente (item 4). Merge nas quatro chaves; o resto do objeto
    // (`submission_id`, `reschedules`, backfill) passa intacto. `quoted_price`
    // e `final_price` não acompanham: o valor do vale é o que foi vendido,
    // não o que será cobrado.
    if (vale !== undefined) {
      // `isVale` acima já garantiu objeto com `vale: true`.
      const extra = (nextExtra ?? current.extra_data) as Record<string, unknown>
      const valeNext: Record<string, unknown> = {}
      const pairs: Array<[string, unknown]> = [
        ['vale_valor', vale.valor],
        ['vale_validade', vale.validade],
        ['vale_presenteado', vale.presenteado],
      ]
      for (const [key, value] of pairs) {
        if (value === undefined || value === extra[key]) continue
        valeNext[key] = value
        changed[key] = value
        from[key] = extra[key] ?? null
      }
      if (Object.keys(valeNext).length > 0) nextExtra = { ...extra, ...valeNext }
    }
    if (nextExtra) update.extra_data = nextExtra

    if (
      quotedPrice !== undefined &&
      !numericEq(quotedPrice, current.quoted_price)
    ) {
      update.quoted_price = quotedPrice
      changed.quoted_price = quotedPrice
      from.quoted_price = current.quoted_price

      // Carimba quoted_at quando o preço orçado SAI de null → valor, e só se
      // quoted_at ainda for null (§4). Nunca reescreve (guarda dupla).
      if (
        quotedPrice !== null &&
        toNum(current.quoted_price) === null &&
        current.quoted_at == null
      ) {
        update.quoted_at = now
      }
    }

    if (depositAmount !== undefined && !numericEq(depositAmount, current.deposit_amount)) {
      update.deposit_amount = depositAmount
      changed.deposit_amount = depositAmount
      from.deposit_amount = current.deposit_amount
    }
    if (nextKept !== (current.deposit_kept === true)) {
      update.deposit_kept = nextKept
      changed.deposit_kept = nextKept
      from.deposit_kept = current.deposit_kept === true
    }

    if (finalPrice !== undefined && !numericEq(finalPrice, current.final_price)) {
      update.final_price = finalPrice
      changed.final_price = finalPrice
      from.final_price = current.final_price
      // `final_price` não dispara carimbo nenhum.
    }

    if (bodyRegion !== undefined && bodyRegion !== (current.body_region ?? null)) {
      update.body_region = bodyRegion
      changed.body_region = bodyRegion
      from.body_region = current.body_region
    }

    if (description !== undefined && description !== (current.description ?? null)) {
      update.description = description
      changed.description = description
      from.description = current.description
    }

    if (style !== undefined && style !== (current.style ?? null)) {
      update.style = style
      changed.style = style
      from.style = current.style
    }

    if (sizeCm !== undefined && !numericEq(sizeCm, current.size_cm)) {
      update.size_cm = sizeCm
      changed.size_cm = sizeCm
      from.size_cm = current.size_cm
    }

    const head = plan?.head && Object.keys(plan.head.update).length > 0 ? plan.head : null
    const hasSelfUpdate = Object.keys(update).length > 0

    if (!hasSelfUpdate && !head) {
      // Nada mudou de fato (mesmo valor que já estava). Não grava nem audita.
      revalidatePath('/admin')
      revalidatePath(`/admin/jobs/${jobId}`)
      return { status: 'ok' }
    }

    // Cabeça ANTES da filha (ordem obrigatória): as duas escritas não são
    // atômicas pelo client. Se a da filha falhar, sobra uma cabeça "sessão 1"
    // sem filhas — estado válido e verdadeiro. A ordem inversa deixaria uma
    // filha apontando para um job que ainda se declara sessão única.
    if (head) {
      const res = await writeSessionHead(admin, head)
      if (!res.ok) return { status: 'error', message: res.message }
      await auditSessionHead(admin, head, current.person_id, jobId, userId)
    }

    if (hasSelfUpdate) {
      let write = admin
        .from('jobs')
        .update(update)
        .eq('id', jobId)
        .is('deleted_at', null)

      // `extra_data` é lido aqui e reescrito inteiro: duas edições simultâneas
      // perderiam uma remarcação. O `updated_at` (trigger em todo UPDATE) serve
      // de versão — se mudou desde a leitura, o update não casa nenhuma linha.
      const guarded = 'extra_data' in update
      if (guarded) write = write.eq('updated_at', current.updated_at)

      const { data: written, error: writeErr } = await write.select('id')

      if (writeErr) {
        // O índice único é a rede de segurança da checagem de colisão: duas
        // abas lançando a mesma sessão ao mesmo tempo passam pela leitura.
        if (isSessionCollision(writeErr) && plan?.self.session_number != null) {
          return { status: 'invalid', reason: sessionTakenMessage(plan.self.session_number) }
        }
        console.error('[updateJob] write error:', writeErr.message)
        return { status: 'error', message: writeErr.message }
      }
      if (guarded && (written ?? []).length === 0) {
        console.warn('[updateJob] concurrent edit detected, update skipped:', jobId)
        return {
          status: 'error',
          message: 'O job mudou enquanto você editava. Recarrega a página.',
        }
      }

      // Auditoria (§4). Falha aqui não desfaz o update já gravado, mas é
      // registrada — o dado sensível não pode ficar sem rastro silenciosamente.
      const { error: auditErr } = await admin.from('events').insert({
        person_id: current.person_id,
        job_id: jobId,
        event_type: 'admin.job_updated',
        source: 'admin',
        actor_id: userId,
        payload: { changed, from },
      })
      if (auditErr) {
        console.error('[updateJob] audit insert failed:', auditErr.message)
      }
    }

    // A fila pode ter mudado (status/preço) e o próprio detalhe também.
    revalidatePath('/admin')
    revalidatePath(`/admin/jobs/${jobId}`)
    if ('scheduled_at' in update) {
      // "Próxima sessão" e status operacional saem das views que a ficha e a
      // lista de Cadastros leem.
      revalidatePath(`/admin/people/${current.person_id}`)
      revalidatePath(CADASTROS_PATH)
    }
    if (vale !== undefined && 'extra_data' in update) {
      // A ficha mostra valor e presenteado na lista de jobs.
      revalidatePath(`/admin/people/${current.person_id}`)
    }
    if (head || SESSION_COLUMNS.some((c) => c in update)) {
      // O rótulo "de Y" e o bloco Projeto aparecem em todas as sessões do
      // projeto (cabeça, irmãs, o pai antigo de quem se desligou), na ficha e
      // no Funil. Revalida o detalhe de job como rota inteira em vez de caçar
      // cada id.
      revalidatePath('/admin/jobs/[id]', 'page')
      revalidatePath(`/admin/people/${current.person_id}`)
    }
    return { status: 'ok' }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'erro desconhecido'
    console.error('[updateJob] throw:', msg)
    return { status: 'error', message: msg }
  }
}

/* ------------------------------------------------------------------
   Criação manual de job (#4d)
   ------------------------------------------------------------------ */

/**
 * Relógio de parede de São Paulo → instante UTC. O `datetime-local` devolve
 * "YYYY-MM-DDTHH:mm" SEM fuso nenhum; ler essa string com o relógio do servidor
 * (UTC na Vercel) empurraria toda sessão três horas pra frente. O admin já
 * EXIBE tudo em America/Sao_Paulo (`admin/_ui/format.ts`), então é nesse fuso
 * que ela também é lida — o que o Julio digita é o que ele lê de volta.
 *
 * Offset fixo em -03:00 porque o Brasil não tem horário de verão desde 2019.
 * Se voltar a ter, este é o único ponto a mudar.
 */
function saoPauloToISO(local: string): string | null {
  const d = new Date(`${local}:00.000-03:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * Espelho do check do banco: `jobs.service_type in ('tattoo','piercing')`.
 * Literal aqui (e não numa constante compartilhada) porque este módulo é
 * 'use server' — constante exportada daqui chega `undefined` no client (ver
 * `lib/domain/job-status.ts`), e o escopo desta entrega não abre `lib/domain`.
 */
const SERVICE_TYPES = ['tattoo', 'piercing'] as const

const createJobSchema = z.object({
  personId: z.string().uuid(),
  description: optionalText(2000),
  bodyRegion: optionalText(200),
  style: optionalText(100),
  sizeCm: z.number().positive().nullable().optional(),
  quotedPrice: z.number().nonnegative().nullable().optional(),
  /** Sinal já pago na criação. Nasce sempre com `deposit_kept` false. */
  depositAmount: z.number().nonnegative().nullable().optional(),
  /** Relógio de parede de São Paulo, direto do `datetime-local`. */
  scheduledAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, { message: 'Data da sessão inválida.' })
    .nullable()
    .optional(),
  /** "A sessão já está combinada com o cliente" — só vale com data. */
  sessionAgreed: z.boolean().optional(),
  /** Tatuagem ou piercing. Ausente → default do banco ('tattoo'). */
  serviceType: z.enum(SERVICE_TYPES).optional(),
  /**
   * Quem executa. String livre (guest de temporada não vira enum), normalizada
   * aqui: trim + lowercase, como o valor canônico gravado. Ausente → 'julio'.
   */
  artist: z
    .string()
    .transform((a) => a.trim().toLowerCase())
    .refine((a) => a.length > 0, { message: 'Informe quem vai executar.' })
    .refine((a) => a.length <= 60, { message: 'Nome do artista muito longo.' })
    .optional(),
  /** Sessão X de Y. Ausente → o job nasce sessão única (três colunas nulas). */
  session: sessionSchema.optional(),
  /**
   * Vale-presente vendido e pago (item 4). Presente → o job nasce
   * `confirmed`, sem data, com `quoted_price` = valor e as quatro chaves em
   * `extra_data`. Não convive com data, sinal, preço orçado nem sessão.
   */
  vale: z
    .object({
      valor: valeValorSchema,
      validade: valeValidadeSchema,
      presenteado: valePresenteadoSchema,
    })
    .optional(),
})

export type CreateJobInput = z.input<typeof createJobSchema>

export type CreateJobResult =
  | { status: 'ok'; jobId: string }
  | { status: 'invalid'; reason: string }
  | { status: 'error'; message: string }

/**
 * Job criado à mão pelo Julio, na ficha da pessoa (#4d). O caminho normal de um
 * job é nascer do formulário público; este é o do cliente que chegou pelo
 * WhatsApp, pela indicação ou pela porta da rua.
 *
 * O status NÃO é escolhido no formulário, é derivado — e a razão é que status
 * aqui é consequência, não opinião: um job nasce `quoted` porque orçar é o
 * primeiro trabalho que ele dá. Só quando existe data E o Julio confirma que a
 * sessão está combinada com o cliente é que ele nasce `confirmed` (com o
 * `confirmed_at` carimbado, mesma regra do `updateJob`). Dali em diante quem
 * move o status é o Funil, como em qualquer job.
 *
 * `quoted_at` segue a mesma regra do `updateJob`: carimba quando o preço orçado
 * existe, não quando o job existe.
 */
export async function createJob(raw: CreateJobInput): Promise<CreateJobResult> {
  // SEMPRE a primeira linha. Sem exceção.
  const { userId } = await requireOperator()

  const parsed = createJobSchema.safeParse(raw)
  if (!parsed.success) {
    console.warn('[createJob] invalid payload:', parsed.error.message)
    return {
      status: 'invalid',
      reason: parsed.error.issues[0]?.message ?? 'Dados inválidos.',
    }
  }
  const {
    personId,
    description,
    bodyRegion,
    style,
    sizeCm,
    quotedPrice,
    depositAmount,
    scheduledAt,
    sessionAgreed,
    serviceType,
    artist,
    session,
    vale,
  } = parsed.data

  // Vale não leva data, sinal, orçado nem sessão: o valor do vale É o orçado,
  // e a data é do presenteado, depois. Recusa em vez de ignorar em silêncio.
  if (
    vale &&
    ((scheduledAt != null && scheduledAt !== '') ||
      sessionAgreed === true ||
      quotedPrice != null ||
      depositAmount != null ||
      session !== undefined)
  ) {
    return {
      status: 'invalid',
      reason: 'Vale-presente não leva data, sinal nem sessão na criação.',
    }
  }

  let scheduledISO: string | null = null
  if (scheduledAt) {
    scheduledISO = saoPauloToISO(scheduledAt)
    if (!scheduledISO) {
      return { status: 'invalid', reason: 'Data da sessão inválida.' }
    }
  }

  // Derivação do status. Sem data não há sessão combinada — o checkbox sozinho
  // não confirma nada, e o client já o desabilita nesse caso.
  const confirmed = scheduledISO !== null && sessionAgreed === true
  // Vale pago nasce confirmado sem data (o `v_person_operational_status` já
  // lê isso como "agendar").
  const status = vale || confirmed ? 'confirmed' : 'quoted'
  const effectiveQuoted = vale ? vale.valor : (quotedPrice ?? null)

  try {
    const admin = createAdminClient()

    // A FK é ON DELETE RESTRICT, então um person_id inexistente estouraria no
    // insert — mas com mensagem de banco. E pessoa soft-deletada passaria pela
    // FK sem passar pela regra: ninguém cria job pra quem foi excluído.
    const { data: person, error: readErr } = await admin
      .from('people')
      .select('id, deleted_at')
      .eq('id', personId)
      .maybeSingle()

    if (readErr) {
      console.error('[createJob] read error:', readErr.message)
      return { status: 'error', message: readErr.message }
    }
    if (!person || person.deleted_at) {
      return { status: 'error', message: 'Pessoa não encontrada.' }
    }

    let plan: SessionPlan | null = null
    if (session !== undefined) {
      const res = await planSession(admin, null, personId, session)
      if (!res.ok) return res.result
      plan = res.plan
    }
    const sessionCols: SessionCols = plan?.self ?? EMPTY_SESSION

    // Cabeça ANTES do insert da filha (mesma ordem do `updateJob`). O evento
    // dela fica para depois do insert: o id da filha é do banco
    // (uuid_generate_v7) e só existe quando o insert devolve.
    const head = plan?.head && Object.keys(plan.head.update).length > 0 ? plan.head : null
    if (head) {
      const res = await writeSessionHead(admin, head)
      if (!res.ok) return { status: 'error', message: res.message }
    }

    const now = new Date().toISOString()
    const insert: Record<string, unknown> = {
      person_id: personId,
      status,
      description: description ?? null,
      body_region: bodyRegion ?? null,
      style: style ?? null,
      size_cm: sizeCm ?? null,
      quoted_price: effectiveQuoted,
      deposit_amount: depositAmount ?? null,
      scheduled_at: scheduledISO,
      // Colunas NOT NULL com default no banco: manda explícito o que a tela
      // mostrou, não o que o banco supõe.
      service_type: serviceType ?? 'tattoo',
      artist: artist ?? 'julio',
      ...sessionCols,
    }
    if (effectiveQuoted != null) insert.quoted_at = now
    if (status === 'confirmed') insert.confirmed_at = now
    // Job comum não leva nenhuma chave `vale*`: `extra_data` fica com o
    // default do banco.
    if (vale) {
      insert.extra_data = {
        vale: true,
        vale_valor: vale.valor,
        vale_validade: vale.validade,
        vale_presenteado: vale.presenteado,
      }
    }

    const { data: created, error: writeErr } = await admin
      .from('jobs')
      .insert(insert)
      .select('id')
      .single()

    if (head) {
      // A cabeça já mudou: o rastro dela vai para o banco mesmo que a filha
      // não tenha nascido — aí sem vínculo e com o motivo.
      if (writeErr || !created) {
        await auditSessionHead(admin, head, personId, null, userId, 'insert da filha falhou')
      } else {
        await auditSessionHead(admin, head, personId, created.id, userId)
      }
    }

    if (writeErr && isSessionCollision(writeErr) && sessionCols.session_number != null) {
      return { status: 'invalid', reason: sessionTakenMessage(sessionCols.session_number) }
    }
    if (writeErr || !created) {
      const msg = writeErr?.message ?? 'insert não retornou o job.'
      console.error('[createJob] write error:', msg)
      return { status: 'error', message: msg }
    }

    // Auditoria. `job.%` cai como classe `operational` na taxonomia da
    // `v_person_last_interaction` — criar job à mão É uma interação
    // operacional, não uma edição de cadastro.
    const { error: auditErr } = await admin.from('events').insert({
      person_id: personId,
      job_id: created.id,
      event_type: 'job.created_manual',
      source: 'admin',
      actor_id: userId,
      payload: {
        created: {
          status,
          service_type: serviceType ?? 'tattoo',
          artist: artist ?? 'julio',
          scheduled_at: scheduledISO,
          quoted_price: effectiveQuoted,
          deposit_amount: depositAmount ?? null,
          deposit_kept: false,
          body_region: bodyRegion ?? null,
          style: style ?? null,
          size_cm: sizeCm ?? null,
          description: description ?? null,
          ...sessionCols,
          ...(vale
            ? {
                vale: {
                  valor: vale.valor,
                  validade: vale.validade,
                  presenteado: vale.presenteado,
                },
              }
            : {}),
        },
        session_agreed: confirmed,
      },
    })
    if (auditErr) {
      console.error('[createJob] audit insert failed:', auditErr.message)
    }

    // Fila (o job entra num grupo), ficha (Jobs ativos) e Cadastros (status
    // operacional e "Próxima sessão" saem das views, que já enxergam o job).
    revalidatePath('/admin')
    revalidatePath(`/admin/people/${personId}`)
    revalidatePath(CADASTROS_PATH)
    if (head) revalidatePath(`/admin/jobs/${head.id}`)
    return { status: 'ok', jobId: created.id }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'erro desconhecido'
    console.error('[createJob] throw:', msg)
    return { status: 'error', message: msg }
  }
}

/* ------------------------------------------------------------------
   Sessões (CRM dez/2026, item 2)
   ------------------------------------------------------------------

   O banco garante a forma de cada linha (checks + índice único parcial), mas
   NÃO o que cruza linhas: pai da mesma pessoa, pai sem pai, Y da cabeça ≥ X das
   filhas. Isso é daqui.
*/

const SESSION_COLUMNS = ['session_number', 'session_total', 'parent_job_id'] as const

type SessionCols = {
  session_number: number | null
  session_total: number | null
  parent_job_id: string | null
}

const EMPTY_SESSION: SessionCols = {
  session_number: null,
  session_total: null,
  parent_job_id: null,
}

type HeadWrite = {
  id: string
  update: Record<string, unknown>
  from: Record<string, unknown>
}

type SessionPlan = {
  /** As três colunas como ficam no próprio job. */
  self: SessionCols
  /** Escrita na cabeça (pode vir vazia: nada a mudar nela). */
  head: HeadWrite | null
}

type PlanResult =
  | { ok: true; plan: SessionPlan }
  | {
      ok: false
      result: { status: 'invalid'; reason: string } | { status: 'error'; message: string }
    }

const HAS_CHILDREN_MESSAGE =
  'Este job tem sessões ligadas a ele. Desfaz a ligação nelas antes.'

function sessionTakenMessage(n: number): string {
  return `Já existe a sessão ${n} neste projeto.`
}

function invalid(reason: string): PlanResult {
  return { ok: false, result: { status: 'invalid', reason } }
}

function readFailed(tag: string, message: string): PlanResult {
  console.error(`[planSession] ${tag}:`, message)
  return { ok: false, result: { status: 'error', message } }
}

type AdminClient = ReturnType<typeof createAdminClient>

/**
 * Valida a sessão pedida e devolve o que gravar, sem gravar nada. `jobId` nulo
 * = job ainda não existe (createJob): não há filhas nem "o próprio job".
 */
async function planSession(
  admin: AdminClient,
  jobId: string | null,
  personId: string,
  input: z.infer<typeof sessionSchema> | null
): Promise<PlanResult> {
  // Sessões que já apontam para este job (ele é cabeça com filhas).
  let childNumbers: number[] = []
  if (jobId) {
    const { data, error } = await admin
      .from('jobs')
      .select('session_number')
      .eq('parent_job_id', jobId)
      .is('deleted_at', null)
    if (error) return readFailed('children read', error.message)
    childNumbers = (data ?? []).map((r) => Number(r.session_number))
  }

  // Regra 6: desmarcar uma cabeça com filhas deixaria as filhas apontando
  // para um job que se declara sessão única.
  if (input === null) {
    if (childNumbers.length > 0) return invalid(HAS_CHILDREN_MESSAGE)
    return { ok: true, plan: { self: { ...EMPTY_SESSION }, head: null } }
  }

  const { number, total, parentJobId } = input

  // Regra 1: sessão 1 é a cabeça, não continua ninguém.
  if (number === 1 && parentJobId !== null) {
    return invalid('A sessão 1 é o começo do projeto: não continua outro job.')
  }
  // Regra 4 (parte 1).
  if (total !== null && total < number) {
    return invalid('O total não pode ser menor que o número da sessão.')
  }
  if (childNumbers.length > 0) {
    // Regra 7: a numeração das filhas conta a partir desta cabeça.
    if (number !== 1) return invalid(HAS_CHILDREN_MESSAGE)
    // Mesmo invariante da regra 4, visto da cabeça: Y ≥ X de toda filha.
    const maxChild = Math.max(...childNumbers)
    if (total !== null && total < maxChild) {
      return invalid(`Este projeto já tem a sessão ${maxChild}: o total não pode ser menor.`)
    }
  }

  // Regra 3 (e a cabeça comum da regra 1): o job guarda o próprio total.
  if (parentJobId === null) {
    return {
      ok: true,
      plan: {
        self: { session_number: number, session_total: total, parent_job_id: null },
        head: null,
      },
    }
  }

  // Regra 2.
  if (parentJobId === jobId) {
    return invalid('Um job não pode ser continuação dele mesmo.')
  }

  const { data: parent, error: parentErr } = await admin
    .from('jobs')
    .select('id, person_id, parent_job_id, session_number, session_total, deleted_at')
    .eq('id', parentJobId)
    .maybeSingle()
  if (parentErr) return readFailed('parent read', parentErr.message)
  if (!parent || parent.deleted_at) {
    return invalid('O job anterior não existe mais.')
  }
  if (parent.person_id !== personId) {
    return invalid('O job anterior é de outra pessoa.')
  }
  if (!canBeSessionHead(parent)) {
    return invalid('O job escolhido não é a sessão 1 de um projeto. Escolhe a sessão 1.')
  }

  let siblingsQuery = admin
    .from('jobs')
    .select('id, session_number')
    .eq('parent_job_id', parent.id)
    .is('deleted_at', null)
  if (jobId) siblingsQuery = siblingsQuery.neq('id', jobId)
  const { data: siblings, error: sibErr } = await siblingsQuery
  if (sibErr) return readFailed('siblings read', sibErr.message)

  const siblingNumbers = (siblings ?? []).map((r) => Number(r.session_number))

  // Regra 5: checagem antes; o índice único fica de rede.
  if (siblingNumbers.includes(number)) return invalid(sessionTakenMessage(number))

  // Regra 4 (parte 2).
  if (total !== null && siblingNumbers.length > 0) {
    const maxSibling = Math.max(...siblingNumbers)
    if (total < maxSibling) {
      return invalid(`Este projeto já tem a sessão ${maxSibling}: o total não pode ser menor.`)
    }
  }

  // Cabeça: sessão única vira 1; o Y informado pela filha mora nela.
  const headUpdate: Record<string, unknown> = {}
  const headFrom: Record<string, unknown> = {}
  if (parent.session_number == null) {
    headUpdate.session_number = 1
    headFrom.session_number = null
  }
  if (total !== (parent.session_total ?? null)) {
    headUpdate.session_total = total
    headFrom.session_total = parent.session_total ?? null
  }

  return {
    ok: true,
    plan: {
      // Filha nunca guarda total: o Y é do projeto, e o projeto é a cabeça.
      self: { session_number: number, session_total: null, parent_job_id: parent.id },
      head: { id: parent.id, update: headUpdate, from: headFrom },
    },
  }
}

/** Escreve na cabeça. A auditoria é `auditSessionHead`, chamada por quem escreve. */
async function writeSessionHead(
  admin: AdminClient,
  head: HeadWrite
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = await admin
    .from('jobs')
    .update(head.update)
    .eq('id', head.id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[writeSessionHead] write error:', error.message)
    return { ok: false, message: error.message }
  }
  if ((data ?? []).length === 0) {
    // Deletado entre a validação e a escrita.
    return { ok: false, message: 'O job anterior não existe mais.' }
  }
  return { ok: true }
}

/**
 * Audita a escrita na cabeça no job DELA, com `reason: 'linked_session'` — o
 * Julio não editou a cabeça; ela mudou porque outra sessão se ligou a ela.
 * `linkedJobId` nulo + `note`: a filha não chegou a ser criada.
 */
async function auditSessionHead(
  admin: AdminClient,
  head: HeadWrite,
  personId: string,
  linkedJobId: string | null,
  userId: string,
  note?: string
): Promise<void> {
  const { error: auditErr } = await admin.from('events').insert({
    person_id: personId,
    job_id: head.id,
    event_type: 'admin.job_updated',
    source: 'admin',
    actor_id: userId,
    payload: {
      changed: head.update,
      from: head.from,
      reason: 'linked_session',
      linked_job_id: linkedJobId,
      ...(note ? { note } : {}),
    },
  })
  if (auditErr) {
    console.error('[auditSessionHead] audit insert failed:', auditErr.message)
  }
}

/** 23505 no índice `jobs_session_unique` = mesma sessão duas vezes no projeto. */
function isSessionCollision(err: { code?: string; message?: string }): boolean {
  return err.code === '23505' && (err.message ?? '').includes('jobs_session_unique')
}

/**
 * timestamptz do PostgREST ("...+00:00") → ISO com "Z". Normaliza o "from" do
 * payload e do histórico para o mesmo formato do "to".
 */
function toISOOrNull(v: string | null | undefined): string | null {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * Compara instantes, não strings: o PostgREST devolve "+00:00" e o
 * `toISOString` devolve "Z" — comparar texto geraria remarcação fantasma.
 */
function instantEq(next: string | null, current: string | null | undefined): boolean {
  const cur = toISOOrNull(current)
  if (next === null || cur === null) return next === cur
  return new Date(next).getTime() === new Date(cur).getTime()
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Postgres numeric chega do PostgREST como number ou string; normaliza. */
function toNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isNaN(n) ? null : n
}

/**
 * Compara o novo número (number|null) com o valor atual do banco, que pode vir
 * como string (numeric do PostgREST). Evita "update fantasma" quando o Julio
 * salva sem ter mexido no campo.
 */
function numericEq(
  next: number | null,
  current: number | string | null | undefined
): boolean {
  const cur = toNum(current)
  if (next === null && cur === null) return true
  if (next === null || cur === null) return false
  return next === cur
}
