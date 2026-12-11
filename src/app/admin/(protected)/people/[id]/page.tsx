import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { z } from 'zod'
import { Alert, Badge, Card, CardHeader } from '@/components/ui'
import { requireOperator } from '@/lib/auth/gate'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatBRL, formatPhoneBR, formatRelativeTime } from '@/lib/format'
import {
  formatDateBR,
  formatDateTimeBR,
  formatDateTimeShortBR,
} from '@/app/admin/_ui/format'
import {
  EventList,
  resolveUserEmails,
  type AdminEvent,
} from '@/app/admin/_ui/events'
import { LOCKABLE_FIELDS, type PersonField } from '@/app/admin/_ui/person-fields'
import { PersonEdit } from './PersonEdit'
import { PersonNotes } from './PersonNotes'
import { PersonTags } from './PersonTags'
import { listTags } from '@/app/actions/tags'
import { PersonDelete } from './PersonDelete'
import { NewJob } from './NewJob'
import type { JobStatus } from '@/lib/domain/job-status'
import { jobStatusTag } from '@/lib/domain/job-outcome'
import { isVale, readVale } from '@/lib/domain/job-vale'
import {
  canBeSessionHead,
  sessionHeadOptionLabel,
  sessionShortLabel,
  type SessionHeadOption,
} from '@/lib/domain/job-session'

/**
 * Detalhe da pessoa (#4c §5 + §5-bis). Leitura + edição com trava por campo.
 * Nenhum dado clínico entra aqui — anamnese/consents/motivations são declarações
 * da pessoa sobre o próprio corpo, o admin não fala por ela.
 */

const ACTIVE_STATUSES: JobStatus[] = ['quoted', 'confirmed', 'no_response']

// Espelho do check de `jobs.service_type`. Qualquer valor fora do par cai no
// próprio texto do banco em vez de sumir da tela.
const SERVICE_TYPE_LABELS: Record<string, string> = {
  tattoo: 'Tatuagem',
  piercing: 'Piercing',
}

const CONSENT_LABELS: Record<string, string> = {
  procedure: 'Procedimento',
  health: 'Saúde',
  lgpd: 'LGPD',
  image: 'Imagem',
  marketing: 'Marketing',
}

type LockInfo = { email: string; locked_at: string }
type AdminLock = { locked_at: string; locked_by: string }

type PersonRow = {
  id: string
  name: string | null
  phone: string | null
  email: string | null
  birth_date: string | null
  lat: number | null
  lng: number | null
  extra_data: Record<string, unknown> | null
  identified_at: string | null
  /** Slugs de `people.tags`. Escritos SÓ pelas actions de tag. */
  tags: string[] | null
}

type JobRow = {
  id: string
  status: JobStatus
  service_type: string
  artist: string
  body_region: string | null
  description: string | null
  quoted_price: number | string | null
  final_price: number | string | null
  deposit_amount: number | string | null
  deposit_kept: boolean | null
  scheduled_at: string | null
  created_at: string
  session_number: number | null
  session_total: number | null
  parent_job_id: string | null
  extra_data: unknown
}

type ConsentRow = {
  consent_type: string
  granted: boolean
  policy_version: string | null
  valid_until: string | null
  created_at: string
}

function truncate(s: string | null | undefined, n = 60): string {
  if (!s) return '—'
  const t = s.trim()
  return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/** Artista é gravado em minúsculas; na tela ele tem nome próprio. */
function capitalize(s: string | null | undefined): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—'
}

export default async function PersonDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { email: operatorEmail } = await requireOperator()

  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) notFound()

  // Atalho da tela de Cadastros (#4d): chega com o formulário de job já aberto.
  const sp = await searchParams
  const openNewJob = (Array.isArray(sp.novo_job) ? sp.novo_job[0] : sp.novo_job) === '1'

  const admin = createAdminClient()

  const { data: personData, error: personErr } = await admin
    .from('people')
    .select('id, name, phone, email, birth_date, lat, lng, extra_data, identified_at, deleted_at, tags')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()

  if (personErr) {
    console.error('[admin/person] load failed:', personErr.message)
    return (
      <div>
        <BackLink />
        <Alert variant="warning" title="Não foi possível carregar a pessoa agora" className="mt-fh-5">
          Recarrega a página em instantes.
        </Alert>
      </div>
    )
  }
  if (!personData) notFound()
  const person = personData as unknown as PersonRow

  const [{ data: jobsData }, { data: consentsData }, { data: eventsData }, tagCatalog] =
    await Promise.all([
      admin
        .from('jobs')
        .select(
          'id, status, service_type, artist, body_region, description, quoted_price, final_price, scheduled_at, created_at, session_number, session_total, parent_job_id, deposit_amount, deposit_kept, extra_data'
        )
        .eq('person_id', id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
      admin
        .from('consents')
        .select('consent_type, granted, policy_version, valid_until, created_at')
        .eq('person_id', id)
        .order('created_at', { ascending: false }),
      admin
        .from('events')
        .select('id, event_type, actor_id, occurred_at')
        .eq('person_id', id)
        .order('occurred_at', { ascending: false })
        .limit(20),
      // Catálogo inteiro (ativas e inativas): o editor precisa das ativas pra
      // oferecer, e o render precisa das inativas pra não tratar como órfã uma
      // tag que só foi aposentada.
      listTags(),
    ])

  const jobs = (jobsData ?? []) as JobRow[]
  const consents = (consentsData ?? []) as ConsentRow[]
  const events = (eventsData ?? []) as AdminEvent[]

  const active = jobs.filter((j) => ACTIVE_STATUSES.includes(j.status))
  const history = jobs.filter((j) => !ACTIVE_STATUSES.includes(j.status))

  // Sessões: o Y de uma filha mora na cabeça. A cabeça é sempre da mesma
  // pessoa (a action garante), então já está nesta lista — a menos que tenha
  // sido excluída, e aí a filha mostra só o número.
  const totalById = new Map(jobs.map((j) => [j.id, j.session_total]))
  const sessionLabels = new Map<string, string>()
  for (const j of jobs) {
    const total = j.parent_job_id ? (totalById.get(j.parent_job_id) ?? null) : j.session_total
    const label = sessionShortLabel(j.session_number, total)
    if (label) sessionLabels.set(j.id, label)
  }

  // Candidatos a "Continuação de" no Novo job.
  const sessionHeads: SessionHeadOption[] = jobs.filter(canBeSessionHead).map((j) => ({
    id: j.id,
    label: sessionHeadOptionLabel(
      j.description,
      j.scheduled_at ? formatDateTimeShortBR(j.scheduled_at) : null
    ),
    sessionTotal: j.session_total,
  }))

  // Consents: a linha mais recente por consent_type (lista já vem desc).
  const latestByType = new Map<string, ConsentRow>()
  for (const c of consents) {
    if (!latestByType.has(c.consent_type)) latestByType.set(c.consent_type, c)
  }
  const latestConsents = [...latestByType.values()]

  const extra = (person.extra_data ?? {}) as Record<string, unknown>
  const rawLocks = (extra.admin_locks ?? {}) as Record<string, AdminLock>

  // Resolve e-mails de actors (eventos) + donos das travas, numa tacada.
  const emails = await resolveUserEmails(admin, [
    ...events.map((e) => e.actor_id),
    ...Object.values(rawLocks).map((l) => l.locked_by),
  ])

  const initial: Record<PersonField, string> = {
    name: str(person.name),
    email: str(person.email),
    phone: str(person.phone),
    birth_date: str(person.birth_date),
    document_type: str(extra.document_type),
    document_number: str(extra.document_number),
    neighborhood: str(extra.neighborhood),
    city: str(extra.city),
    instagram: str(extra.instagram),
    occupation: str(extra.occupation),
    preferred_channel: str(extra.preferred_channel),
  }

  const locks: Partial<Record<PersonField, LockInfo>> = {}
  for (const field of LOCKABLE_FIELDS) {
    const l = rawLocks[field]
    if (l) {
      locks[field] = {
        email: emails[l.locked_by] ?? '',
        locked_at: l.locked_at,
      }
    }
  }

  const displayName = person.name?.trim() || formatPhoneBR(person.phone)
  const hasGeo = person.lat != null && person.lng != null

  return (
    <div>
      <BackLink />

      <h1 className="mt-fh-4 mb-fh-5">{displayName}</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-fh-5 items-start">
        {/* ── Esquerda: edição + fatos do sistema + extra_data ── */}
        <div className="flex flex-col gap-fh-5">
          <Card>
            <CardHeader
              title="Dados"
              description="Clique no lápis para editar um campo. O cadeado marca o que o formulário não pode mais sobrescrever."
            />
            <PersonEdit
              personId={person.id}
              operatorEmail={operatorEmail}
              initial={initial}
              locks={locks}
            />

            <dl className="mt-fh-5 flex flex-col gap-fh-1">
              <Fact label="Identificado em" value={formatDateTimeBR(person.identified_at)} />
              <Fact
                label="Coordenadas"
                value={hasGeo ? `${person.lat}, ${person.lng}` : '—'}
              />
            </dl>

            <ExtraData data={person.extra_data} />
          </Card>

          {/* Tags (Fase 4, Bloco 5). Card próprio, acima das observações: a
              tag é o rótulo que se lê de relance, a nota é o que se lê com
              calma. E ela não entra no PersonEdit porque `people.tags` tem um
              escritor só — as actions de tag —, então não faz sentido dentro
              de um formulário cujo assunto é a disputa com o cadastro público. */}
          <Card>
            <CardHeader
              title="Tags"
              description="Rótulo manual do contato. Renomear uma tag reflete em todo mundo; excluir deixa quem tinha com uma badge cinza, removível."
            />
            <PersonTags
              personId={person.id}
              initialTags={Array.isArray(person.tags) ? person.tags : []}
              catalog={tagCatalog}
            />
          </Card>

          {/* Observações vivas (Bloco 5B). Card próprio, não uma linha do
              PersonEdit: nota é texto corrido que se lê e se reescreve, não um
              campo travável que o formulário público dispute. */}
          <Card>
            <CardHeader
              title="Observações"
              description="Só aparece aqui — nunca na lista de Cadastros nem na busca."
            />
            <PersonNotes personId={person.id} initial={str(extra.admin_notes)} />
          </Card>
        </div>

        {/* ── Direita: jobs + consents + eventos ── */}
        <div className="flex flex-col gap-fh-5">
          <Card>
            <CardHeader
              title="Jobs ativos"
              action={<Badge variant="neutral">{active.length}</Badge>}
            />
            <NewJob
              personId={person.id}
              sessionHeads={sessionHeads}
              defaultOpen={openNewJob}
            />
            <JobList jobs={active} sessionLabels={sessionLabels} />
          </Card>

          <Card>
            <CardHeader
              title="Histórico"
              action={<Badge variant="neutral">{history.length}</Badge>}
            />
            <JobList jobs={history} sessionLabels={sessionLabels} muted />
          </Card>

          <Card>
            <CardHeader title="Consentimentos" />
            {latestConsents.length > 0 ? (
              <ul className="flex flex-col gap-fh-2">
                {latestConsents.map((c) => (
                  <li
                    key={c.consent_type}
                    className="flex items-baseline justify-between gap-fh-3 border-b border-fh-subtle pb-fh-2"
                  >
                    <span>
                      {CONSENT_LABELS[c.consent_type] ?? c.consent_type}{' '}
                      <span className={c.granted ? undefined : 'text-fh-accent'}>
                        {c.granted ? '✓' : '✗'}
                      </span>
                      <span className="fh-micro block">
                        {c.policy_version ?? '—'}
                        {c.valid_until
                          ? ` · vale até ${formatDateBR(c.valid_until)}`
                          : ''}
                      </span>
                    </span>
                    <span className="fh-micro whitespace-nowrap">
                      {formatRelativeTime(c.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="fh-micro">Sem consentimentos.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Últimos eventos" />
            <EventList events={events} actorEmails={emails} />
          </Card>
        </div>
      </div>

      {/* Zona inferior: a ação que encerra o cadastro fica longe de tudo que se
          usa no dia a dia, e fora da lista. */}
      <PersonDelete personId={person.id} displayName={displayName} />
    </div>
  )
}

function JobList({
  jobs,
  sessionLabels,
  muted,
}: {
  jobs: JobRow[]
  /** id do job → "2/3". Ausente = sessão única. */
  sessionLabels: Map<string, string>
  muted?: boolean
}) {
  if (jobs.length === 0) {
    return <p className="fh-micro">Nenhum.</p>
  }
  return (
    <ul className="flex flex-col">
      {jobs.map((j) => {
        const session = sessionLabels.get(j.id)
        const tag = jobStatusTag(j.status, j.deposit_kept)
        // Sinal perdido: o job não rendeu o orçado — o valor que conta é o
        // sinal, já ao lado do status. À direita fica "—".
        const price = tag.depositLost ? null : (j.final_price ?? j.quoted_price)
        const marcadoVale = isVale(j.extra_data)
        const vale = marcadoVale ? readVale(j.extra_data) : null
        return (
          <li key={j.id} className="border-b border-fh-subtle py-fh-3">
            <Link
              href={`/admin/jobs/${j.id}`}
              className={`block no-underline ${muted ? 'opacity-70' : ''}`}
            >
              <div className="flex items-baseline justify-between gap-fh-3">
                <span className="flex items-center gap-fh-2 min-w-0">
                  <Badge variant={tag.variant}>{tag.label}</Badge>
                  {tag.depositLost && (
                    <span className="fh-tnum whitespace-nowrap">
                      {formatBRL(j.deposit_amount)}
                    </span>
                  )}
                  {j.body_region && <span className="truncate">{j.body_region}</span>}
                </span>
                <span className="fh-micro fh-tnum whitespace-nowrap">
                  {formatBRL(price)}
                </span>
              </div>
              {/* Tipo e artista numa linha micro própria, no mesmo lugar em
                  todo job: linha fixa se lê varrendo a coluna, e sobrevive a
                  390px melhor que um segundo badge disputando a primeira
                  linha com o status. */}
              <div className="fh-micro mt-fh-1">
                {SERVICE_TYPE_LABELS[j.service_type] ?? j.service_type ?? '—'} ·{' '}
                {capitalize(j.artist)}
              </div>
              {/* Vale (item 4) em linha própria pelo mesmo motivo: a 390px
                  não cabe na linha do status. O job é de quem comprou; o
                  presenteado é só o nome. */}
              {marcadoVale && (
                <div className="fh-micro flex flex-wrap items-center gap-fh-2 mt-fh-1">
                  <Badge variant="neutral">Vale</Badge>
                  {vale && (
                    <span className="fh-tnum">
                      {formatBRL(vale.valor)} · para {vale.presenteado}
                    </span>
                  )}
                </div>
              )}
              <div className="flex items-baseline justify-between gap-fh-3 mt-fh-1">
                <span className="fh-micro truncate">
                  {session && (
                    <span className="fh-tnum">
                      <span className="sr-only">Sessão </span>
                      {session} ·{' '}
                    </span>
                  )}
                  {truncate(j.description)}
                </span>
                <span className="fh-micro whitespace-nowrap">
                  {formatRelativeTime(j.created_at)}
                </span>
              </div>
              {j.scheduled_at && (
                <div className="fh-micro fh-tnum mt-fh-1">
                  Sessão · {formatDateTimeShortBR(j.scheduled_at)}
                </div>
              )}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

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

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-fh-3">
      <dt className="fh-micro">{label}</dt>
      <dd className="fh-tnum text-right">{value}</dd>
    </div>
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
