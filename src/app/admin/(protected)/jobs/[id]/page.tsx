import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireOperator } from '@/lib/auth/gate'
import { createAdminClient } from '@/lib/supabase/admin'
import { ArrowLeft, AlertTriangle } from 'lucide-react'
import { formatBRL, formatPhoneBR, formatRelativeTime } from '@/lib/format'
import { Alert, Badge, Card, CardHeader } from '@/components/ui'
import {
  formatDateTimeBR,
  formatDateTimeShortBR,
  spDateTimeLocal,
  spToday,
} from '@/app/admin/_ui/format'
import {
  EventList,
  resolveActorEmails,
  type AdminEvent,
} from '@/app/admin/_ui/events'
import { JobDetail, type JobEditable, type ValeEditable } from './JobDetail'
import type { JobStatus } from '@/lib/domain/job-status'
import { isVale, readVale } from '@/lib/domain/job-vale'
import { jobStatusTag } from '@/lib/domain/job-outcome'
import {
  NO_PARENT,
  SESSION_FORM_OFF,
  canBeSessionHead,
  sessionHeadOptionLabel,
  sessionLabel,
  type SessionFormState,
  type SessionHeadOption,
} from '@/lib/domain/job-session'

/**
 * Detalhe do job (#4c §3). Server Component atrás do gate. A razão de existir da
 * tela é a coluna central — a anamnese que o Julio lê antes de tatuar. Contraste
 * alto nos alertas clínicos é requisito de segurança, não de estética.
 */

type PersonJoin = { id: string; name: string | null; phone: string | null }

type ClinicalRow = {
  has_allergies: boolean | null
  allergies_detail: string | null
  takes_medication: boolean | null
  medications_detail: string | null
  has_diabetes: boolean | null
  has_skin_condition: boolean | null
  skin_condition_detail: string | null
  pregnancy_status: string | null
  health_notes: string | null
  recent_substances: string | null
  filled_at: string | null
}

type ConsentRow = {
  consent_type: string
  granted: boolean
  policy_version: string | null
  granted_at: string
}

type MotivationRow = { content: string; recorded_at: string }

/** Outro job da mesma pessoa: candidato a "Continuação de". */
type SiblingRow = {
  id: string
  description: string | null
  scheduled_at: string | null
  session_number: number | null
  session_total: number | null
  parent_job_id: string | null
}

/** Uma sessão do projeto (cabeça ou filha), para o bloco Projeto. */
type ProjectRow = {
  id: string
  status: JobStatus
  session_number: number | null
  session_total: number | null
  parent_job_id: string | null
  scheduled_at: string | null
  final_price: number | string | null
  deposit_amount: number | string | null
  deposit_kept: boolean | null
}

type JobRow = {
  id: string
  person_id: string
  status: JobStatus
  quoted_price: number | string | null
  final_price: number | string | null
  quoted_at: string | null
  confirmed_at: string | null
  executed_at: string | null
  cancelled_at: string | null
  scheduled_at: string | null
  description: string | null
  body_region: string | null
  style: string | null
  size_cm: number | string | null
  deposit_amount: number | string | null
  deposit_kept: boolean | null
  extra_data: Record<string, unknown> | null
  created_at: string
  session_number: number | null
  session_total: number | null
  parent_job_id: string | null
  people: PersonJoin | PersonJoin[] | null
  clinical_records: ClinicalRow[] | null
  consents: ConsentRow[] | null
  motivations: MotivationRow[] | null
}

const PREGNANCY_LABELS: Record<string, string> = {
  pregnant: 'Gestante',
  breastfeeding: 'Amamentando',
  no: 'Não',
  prefer_not_say: 'Prefere não dizer',
  not_applicable: 'Não se aplica',
}

const SUBSTANCE_LABELS: Record<string, string> = {
  will_not: 'Não pretende',
  will: 'Pretende',
  discuss_in_session: 'Vai conversar na hora',
}

const CONSENT_LABELS: Record<string, string> = {
  procedure: 'Procedimento',
  health: 'Saúde',
  lgpd: 'LGPD',
  image: 'Imagem',
  marketing: 'Marketing',
}

function toNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isNaN(n) ? null : n
}

/**
 * Vale-presente → estado do formulário. Marca presente com dado malformado
 * ainda abre o bloco (com o que der pra ler), para o Julio poder consertar:
 * a action só aceita edição de vale em job que já tem a marca.
 */
function valeEditable(extra: Record<string, unknown> | null): ValeEditable | null {
  if (!isVale(extra)) return null
  const today = spToday()
  const vale = readVale(extra)
  if (vale) {
    return {
      valor: String(vale.valor),
      validade: vale.validade,
      presenteado: vale.presenteado,
      today,
    }
  }
  const raw = extra ?? {}
  const asText = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
  return {
    valor: asText(raw.vale_valor),
    validade: asText(raw.vale_validade),
    presenteado: asText(raw.vale_presenteado),
    today,
  }
}

function onePerson(row: JobRow): PersonJoin | null {
  const p = Array.isArray(row.people) ? row.people[0] : row.people
  return p ?? null
}

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireOperator()

  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) notFound()

  const admin = createAdminClient()

  const { data, error } = await admin
    .from('jobs')
    .select(
      `id, person_id, status, quoted_price, final_price,
       quoted_at, confirmed_at, executed_at, cancelled_at, scheduled_at,
       description, body_region, style, size_cm, deposit_amount, deposit_kept,
       extra_data, created_at,
       session_number, session_total, parent_job_id,
       people ( id, name, phone ),
       clinical_records ( has_allergies, allergies_detail, takes_medication, medications_detail, has_diabetes, has_skin_condition, skin_condition_detail, pregnancy_status, health_notes, recent_substances, filled_at ),
       consents ( consent_type, granted, policy_version, granted_at ),
       motivations ( content, recorded_at )`
    )
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) {
    console.error('[admin/job] load failed:', error.message)
    return (
      <div>
        <BackLink />
        <Alert variant="warning" title="Não foi possível carregar o job agora" className="mt-fh-5">
          Recarrega a página em instantes.
        </Alert>
      </div>
    )
  }

  if (!data) notFound()
  const job = data as unknown as JobRow

  // Projeto: a cabeça é o pai, ou o próprio job se ele é sessão sem pai.
  const headId = job.parent_job_id ?? (job.session_number != null ? job.id : null)

  const [{ data: eventsData }, { data: siblingsData }, { data: projectData }] =
    await Promise.all([
      admin
        .from('events')
        .select('id, event_type, actor_id, occurred_at')
        .eq('job_id', id)
        .order('occurred_at', { ascending: false })
        .limit(20),
      admin
        .from('jobs')
        .select('id, description, scheduled_at, session_number, session_total, parent_job_id')
        .eq('person_id', job.person_id)
        .neq('id', job.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
      headId
        ? admin
            .from('jobs')
            .select('id, status, session_number, session_total, parent_job_id, scheduled_at, final_price, deposit_amount, deposit_kept')
            .or(`id.eq.${headId},parent_job_id.eq.${headId}`)
            .is('deleted_at', null)
        : Promise.resolve({ data: [] as ProjectRow[] }),
    ])

  const events = (eventsData ?? []) as AdminEvent[]
  const actorEmails = await resolveActorEmails(admin, events)

  const person = onePerson(job)
  const displayName = person?.name?.trim() || formatPhoneBR(person?.phone)

  const clinical =
    [...(job.clinical_records ?? [])].sort((a, b) =>
      (b.filled_at ?? '').localeCompare(a.filled_at ?? '')
    )[0] ?? null

  const motivation =
    [...(job.motivations ?? [])].sort((a, b) =>
      (b.recorded_at ?? '').localeCompare(a.recorded_at ?? '')
    )[0] ?? null

  const consents = [...(job.consents ?? [])].sort((a, b) =>
    (b.granted_at ?? '').localeCompare(a.granted_at ?? '')
  )

  // Sessões do projeto em ordem de número. O Y é sempre o da cabeça.
  const project = ((projectData ?? []) as ProjectRow[]).sort(
    (a, b) => (a.session_number ?? 0) - (b.session_number ?? 0)
  )
  const headTotal = headId
    ? (project.find((p) => p.id === headId)?.session_total ?? null)
    : null
  const currentSessionLabel = sessionLabel(job.session_number, headTotal)

  const sessionHeads: SessionHeadOption[] = ((siblingsData ?? []) as SiblingRow[])
    .filter(canBeSessionHead)
    .map((j) => ({
      id: j.id,
      label: sessionHeadOptionLabel(
        j.description,
        j.scheduled_at ? formatDateTimeShortBR(j.scheduled_at) : null
      ),
      sessionTotal: j.session_total,
    }))

  const session: SessionFormState =
    job.session_number == null
      ? SESSION_FORM_OFF
      : {
          enabled: true,
          number: String(job.session_number),
          total: headTotal == null ? '' : String(headTotal),
          // X ≥ 2 sem pai é a cabeça órfã: no Select, "não está no CRM".
          parentId: job.parent_job_id ?? (job.session_number >= 2 ? NO_PARENT : ''),
        }

  const initial: JobEditable = {
    status: job.status,
    depositKept: job.deposit_kept === true,
    quotedPrice: toNum(job.quoted_price),
    finalPrice: toNum(job.final_price),
    depositAmount: toNum(job.deposit_amount),
    bodyRegion: job.body_region,
    description: job.description,
    style: job.style,
    sizeCm: toNum(job.size_cm),
    scheduledAt: spDateTimeLocal(job.scheduled_at),
    session,
    vale: valeEditable(job.extra_data),
  }

  const timestamps: Array<{ label: string; at: string | null }> = [
    { label: 'Orçado em', at: job.quoted_at },
    { label: 'Confirmado em', at: job.confirmed_at },
    { label: 'Executado em', at: job.executed_at },
    { label: 'Cancelado em', at: job.cancelled_at },
  ].filter((t) => t.at)

  // Histórico de remarcação (`updateJob`). Leitura defensiva: o jsonb aceita
  // qualquer coisa, e um formato inesperado não pode derrubar a página.
  const reschedules = job.extra_data?.reschedules
  const rescheduleRows: Array<{ label: string; value: string }> =
    Array.isArray(reschedules) && reschedules.length > 0
      ? [
          {
            label: 'Data original da sessão',
            value: formatDateTimeBR(
              (reschedules[0] as { from?: string | null } | null)?.from ?? null
            ),
          },
          { label: 'Remarcações', value: String(reschedules.length) },
        ]
      : []

  return (
    <div>
      <BackLink />

      <div className="mt-fh-4 grid grid-cols-1 lg:grid-cols-3 gap-fh-5 items-start">
        {/* ── Coluna esquerda: Job ── */}
        <Card as="section">
          <CardHeader
            title="Job"
            description={`criado ${formatRelativeTime(job.created_at)}`}
          />

          <div className="mb-fh-5">
            {person ? (
              <Link href={`/admin/people/${person.id}`}>{displayName}</Link>
            ) : (
              <span>{displayName}</span>
            )}
            <div className="fh-micro fh-tnum">{formatPhoneBR(person?.phone)}</div>
            {currentSessionLabel && <div className="fh-tnum mt-fh-1">{currentSessionLabel}</div>}
          </div>

          <JobDetail jobId={job.id} initial={initial} sessionHeads={sessionHeads} />

          {(timestamps.length > 0 || rescheduleRows.length > 0) && (
            <dl className="mt-fh-5 flex flex-col gap-fh-1">
              {timestamps.map((t) => (
                <div key={t.label} className="flex justify-between gap-fh-3">
                  <dt className="fh-micro">{t.label}</dt>
                  <dd className="fh-tnum text-right">{formatDateTimeBR(t.at)}</dd>
                </div>
              ))}
              {rescheduleRows.map((r) => (
                <div key={r.label} className="flex justify-between gap-fh-3">
                  <dt className="fh-micro">{r.label}</dt>
                  <dd className="fh-tnum text-right">{r.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {project.length > 0 && (
            <ProjectBlock sessions={project} currentId={job.id} headTotal={headTotal} />
          )}

          <ExtraData data={job.extra_data} />
        </Card>

        {/* ── Coluna central: Anamnese ── */}
        <Card as="section">
          <CardHeader title="Anamnese" />
          <Anamnese clinical={clinical} />
        </Card>

        {/* ── Coluna direita: Contexto ── */}
        <Card as="section">
          <CardHeader title="Contexto" />

          <SubTitle>Motivação</SubTitle>
          {motivation ? (
            <div className="mb-fh-5">
              <p>{motivation.content}</p>
              <p className="fh-micro">{formatRelativeTime(motivation.recorded_at)}</p>
            </div>
          ) : (
            <p className="fh-micro mb-fh-5">Sem motivação registrada.</p>
          )}

          <SubTitle>Consentimentos deste job</SubTitle>
          {consents.length > 0 ? (
            <ul className="mb-fh-5 flex flex-col gap-fh-2">
              {consents.map((c, i) => (
                <li
                  key={`${c.consent_type}-${i}`}
                  className="flex items-baseline justify-between gap-fh-3 border-b border-fh-subtle pb-fh-2"
                >
                  <span>
                    {CONSENT_LABELS[c.consent_type] ?? c.consent_type}{' '}
                    <span className={c.granted ? undefined : 'text-fh-accent'}>
                      {c.granted ? '✓' : '✗'}
                    </span>
                    {c.policy_version && (
                      <span className="fh-micro block">{c.policy_version}</span>
                    )}
                  </span>
                  <span className="fh-micro whitespace-nowrap">
                    {formatRelativeTime(c.granted_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fh-micro mb-fh-5">Sem consentimentos neste job.</p>
          )}

          <SubTitle>Últimos eventos</SubTitle>
          <EventList events={events} actorEmails={actorEmails} />
        </Card>
      </div>
    </div>
  )
}

// ── Anamnese ──────────────────────────────────────────────

function Anamnese({ clinical }: { clinical: ClinicalRow | null }) {
  if (!clinical) {
    return <p className="fh-micro">Anamnese não preenchida para esta sessão.</p>
  }

  const pregHigh =
    clinical.pregnancy_status === 'pregnant' ||
    clinical.pregnancy_status === 'breastfeeding'

  const noFlags =
    clinical.has_allergies !== true &&
    clinical.takes_medication !== true &&
    clinical.has_diabetes !== true &&
    clinical.has_skin_condition !== true
  const pregClear =
    clinical.pregnancy_status === 'no' ||
    clinical.pregnancy_status === 'not_applicable' ||
    clinical.pregnancy_status === 'prefer_not_say' ||
    clinical.pregnancy_status == null
  const substancesClear = clinical.recent_substances === 'will_not'
  const notesEmpty = !clinical.health_notes?.trim()

  if (noFlags && pregClear && substancesClear && notesEmpty) {
    return <Alert variant="success" title="Anamnese sem alertas." />
  }

  return (
    <div className="flex flex-col gap-fh-3">
      {/*
        Alergia é o ÚNICO alerta em `critical` (Oxblood pleno): é o caso de
        segurança que não pode passar batido enquanto o Julio tatua. Os outros
        flags clínicos são `warning` (Terracota) — importantes, mas não podem
        competir com ele, senão nada mais salta.
      */}
      {clinical.has_allergies === true ? (
        <Alert
          variant="critical"
          title="Alergia registrada"
          icon={<AlertTriangle size={22} strokeWidth={1.5} />}
        >
          {clinical.allergies_detail?.trim() ||
            'Sem detalhe informado — confirme com o cliente antes de iniciar.'}
        </Alert>
      ) : (
        <NormalField label="Alergias" value="Não" />
      )}

      {clinical.takes_medication === true ? (
        <ClinicalFlag title="Medicação" detail={clinical.medications_detail} />
      ) : (
        <NormalField label="Medicação" value="Não" />
      )}

      {clinical.has_diabetes === true ? (
        <ClinicalFlag title="Diabetes" detail={null} />
      ) : (
        <NormalField label="Diabetes" value="Não" />
      )}

      {clinical.has_skin_condition === true ? (
        <ClinicalFlag title="Condição de pele" detail={clinical.skin_condition_detail} />
      ) : (
        <NormalField label="Condição de pele" value="Não" />
      )}

      {pregHigh ? (
        <ClinicalFlag
          title="Gravidez"
          detail={PREGNANCY_LABELS[clinical.pregnancy_status ?? ''] ?? clinical.pregnancy_status}
        />
      ) : (
        <NormalField
          label="Gravidez"
          value={PREGNANCY_LABELS[clinical.pregnancy_status ?? ''] ?? '—'}
        />
      )}

      <NormalField
        label="Substâncias (24h)"
        value={SUBSTANCE_LABELS[clinical.recent_substances ?? ''] ?? '—'}
      />

      {clinical.health_notes?.trim() && (
        <NormalField label="Anotações gerais" value={clinical.health_notes} />
      )}

      <NormalField label="Preenchida em" value={formatDateTimeBR(clinical.filled_at)} />
    </div>
  )
}

/** Flag clínico não-crítico: atenção, não alarme (Terracota). */
function ClinicalFlag({ title, detail }: { title: string; detail: string | null }) {
  return (
    <Alert variant="warning" title={title}>
      {detail?.trim() || 'Sem detalhe informado.'}
    </Alert>
  )
}

function NormalField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-fh-3 border-b border-fh-subtle pb-fh-2">
      <span className="fh-micro">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  )
}

// ── Projeto ───────────────────────────────────────────────

/**
 * Todas as sessões do projeto, uma por linha. Server-rendered: depois de um
 * Salvar que mexe na sessão, o `revalidatePath` da action redesenha o bloco.
 * O total soma só o que foi executado — orçado de sessão futura não é receita.
 */
function ProjectBlock({
  sessions,
  currentId,
  headTotal,
}: {
  sessions: ProjectRow[]
  currentId: string
  headTotal: number | null
}) {
  const executedSum = sessions
    .filter((s) => s.status === 'executed')
    .reduce((acc, s) => acc + (toNum(s.final_price) ?? 0), 0)

  return (
    <div className="mt-fh-5">
      <SubTitle>Projeto</SubTitle>
      <ul className="flex flex-col">
        {sessions.map((s) => {
          const current = s.id === currentId
          const tag = jobStatusTag(s.status, s.deposit_kept)
          return (
            <li
              key={s.id}
              className={`border-b border-fh-subtle py-fh-2 ${current ? 'font-semibold' : ''}`}
              aria-current={current ? 'page' : undefined}
            >
              <Link href={`/admin/jobs/${s.id}`} className="block no-underline">
                <div className="flex items-baseline justify-between gap-fh-3">
                  <span className="fh-tnum">
                    {sessionLabel(s.session_number, headTotal) ?? '—'}
                    {current && <span className="fh-micro"> · este</span>}
                  </span>
                  {/* `formatBRL(0)` é "R$ 0,00": sessão já paga aparece como
                      zero, não como vazio. */}
                  <span className="fh-tnum whitespace-nowrap">{formatBRL(s.final_price)}</span>
                </div>
                <div className="flex items-center justify-between gap-fh-3 mt-fh-1">
                  <span className="fh-micro fh-tnum">
                    {s.scheduled_at ? formatDateTimeShortBR(s.scheduled_at) : 'Sem data'}
                  </span>
                  <span className="flex items-center gap-fh-2">
                    <Badge variant={tag.variant}>{tag.label}</Badge>
                    {tag.depositLost && (
                      <span className="fh-micro fh-tnum">{formatBRL(s.deposit_amount)}</span>
                    )}
                  </span>
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
      <div className="flex justify-between gap-fh-3 pt-fh-2">
        <span className="fh-micro">Total executado</span>
        <span className="fh-tnum">{formatBRL(executedSum)}</span>
      </div>
    </div>
  )
}

// ── Blocos auxiliares ─────────────────────────────────────

function ExtraData({ data }: { data: Record<string, unknown> | null }) {
  if (!data || Object.keys(data).length === 0) return null
  return (
    <details className="mt-fh-5">
      <summary className="fh-eyebrow cursor-pointer">extra_data</summary>
      <pre className="mt-fh-2 p-fh-3 bg-fh-sunken rounded-fh-md overflow-x-auto fh-micro fh-tnum">
        {JSON.stringify(data, null, 2)}
      </pre>
    </details>
  )
}

function BackLink() {
  return (
    <Link href="/admin" className="inline-flex items-center gap-fh-2 no-underline">
      <ArrowLeft size={18} strokeWidth={1.5} />
      Fila
    </Link>
  )
}

function SubTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="fh-eyebrow mb-fh-2">{children}</h3>
}
