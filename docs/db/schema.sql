-- Schema — Flag Haus CRM
-- Gerado por `npm run moas`. Não editar à mão.
--
-- ⚠️ NÃO TESTADO: este arquivo nunca foi executado contra um banco vazio.
--    Reconstrução do schema a partir dele é presumida, não verificada.
--
-- ALVO: um projeto Supabase NOVO e vazio.
-- Requer os roles `anon`, `authenticated`, `service_role` e as extensões
-- do catálogo Supabase. NÃO roda em Postgres vanilla.
--
-- NÃO contém dados. NÃO contém os schemas geridos pelo Supabase
-- (auth, storage, realtime, vault) — apenas o `public`.

set check_function_bodies = off;

-- 1. extensões
create schema if not exists "extensions";
create schema if not exists "vault";
create extension if not exists "pg_stat_statements" with schema "extensions";
create extension if not exists "pgcrypto" with schema "extensions";
create extension if not exists "plpgsql" with schema "pg_catalog";
create extension if not exists "postgis" with schema "extensions";
create extension if not exists "supabase_vault" with schema "vault";
create extension if not exists "unaccent" with schema "public";
create extension if not exists "uuid-ossp" with schema "extensions";

-- 2. enums
create type "public"."consent_type" as enum ('procedure', 'lgpd', 'image', 'marketing', 'health');
create type "public"."job_status" as enum ('quoted', 'confirmed', 'executed', 'cancelled', 'no_response');
create type "public"."lifecycle_stage" as enum ('lead', 'prospect', 'opportunity', 'customer', 'recurring', 'dormant', 'lost');
create type "public"."user_role" as enum ('admin', 'viewer');

-- 3. funções
CREATE OR REPLACE FUNCTION public.calendar_events_between(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS TABLE(event_id uuid, kind text, title text, starts_at timestamp with time zone, ends_at timestamp with time zone, all_day boolean, category text, origin text, editable boolean, artist text, service_type text, person_id uuid, person_name text, person_phone text, person_tags text[], meta jsonb)
 LANGUAGE sql
 STABLE
AS $function$
  select
    e.id as event_id,
    'event'::text as kind,
    e.title,
    e.starts_at,
    e.ends_at,
    e.all_day,
    e.category,
    e.origin,
    (e.origin = 'crm') as editable,
    e.artist,
    e.service_type,
    e.person_id,
    p.name as person_name,
    p.phone as person_phone,
    p.tags as person_tags,
    jsonb_build_object(
      'description', e.description,
      'creator_email', e.creator_email,
      'match_source', e.match_source,
      'flags', e.meta_source
    ) as meta
  from public.calendar_events e
  join public.calendar_sources s on s.id = e.source_id and s.is_active
  left join public.people p on p.id = e.person_id and p.deleted_at is null
  where e.status = 'confirmed'
    and e.starts_at < p_end
    and coalesce(e.ends_at, e.starts_at) >= p_start

  union all

  select
    null::uuid as event_id,
    'birthday'::text as kind,
    'Aniversário — ' || p.name as title,
    b.occ_start as starts_at,
    b.occ_start + interval '1 day' as ends_at,
    true as all_day,
    'aniversario'::text as category,
    'birthday'::text as origin,
    false as editable,
    null::text as artist,
    null::text as service_type,
    p.id as person_id,
    p.name as person_name,
    p.phone as person_phone,
    p.tags as person_tags,
    '{}'::jsonb as meta
  from public.people p
  cross join generate_series(
    extract(year from (p_start at time zone 'America/Sao_Paulo'))::int,
    extract(year from (p_end   at time zone 'America/Sao_Paulo'))::int
  ) as y
  cross join lateral (
    select (
      (p.birth_date + make_interval(years => y - extract(year from p.birth_date)::int))::date::timestamp
    ) at time zone 'America/Sao_Paulo' as occ_start
  ) b
  where p.deleted_at is null
    and p.birth_date is not null
    and b.occ_start < p_end
    and b.occ_start + interval '1 day' >= p_start
$function$;

CREATE OR REPLACE FUNCTION public.f_norm(t text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ select lower(public.unaccent(coalesce(t,''))) $function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_anamnese(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
  v_phone         text;
  v_submission_id text;
  v_birth_date    date;
  v_person_id     uuid;
  v_job_id        uuid;
  v_consent       jsonb;
  v_motivation    text;
  v_clinical      jsonb;
  v_locks         jsonb;
  v_incoming_extra jsonb;
  v_service_type  text;
  v_artist        text;
begin
  -- ── validações ────────────────────────────────────────────────────
  v_phone := payload->>'phone';
  if v_phone is null or v_phone !~ '^\+[1-9]\d{7,14}$' then
    raise exception 'invalid_phone';
  end if;

  v_submission_id := payload->>'submission_id';
  if v_submission_id is null or v_submission_id !~
     '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'invalid_submission_id';
  end if;

  v_birth_date := (payload->>'birth_date')::date;
  if v_birth_date is null then
    raise exception 'birth_date_required';
  end if;

  if extract(year from age(current_date, v_birth_date)) < 18 then
    raise exception 'minor_not_allowed';
  end if;

  -- ── serviço e artista do job (dez/2026) ──────────────────────────
  -- Ausentes no payload = caso majoritário (tattoo/julio), mesmo default das
  -- colunas (Decisão #034). Payload antigo segue funcionando sem mudança.
  v_service_type := coalesce(nullif(trim(payload->>'service_type'), ''), 'tattoo');
  if v_service_type not in ('tattoo', 'piercing') then
    raise exception 'invalid_service_type';
  end if;
  v_artist := lower(coalesce(nullif(trim(payload->>'artist'), ''), 'julio'));

  -- ── LER LOCKS EXISTENTES ─────────────────────────────────────────
  select coalesce(extra_data->'admin_locks', '{}'::jsonb)
  into v_locks
  from public.people
  where phone = v_phone and deleted_at is null;

  v_locks := coalesce(v_locks, '{}'::jsonb);
  v_incoming_extra := coalesce(payload->'extra_data', '{}'::jsonb);

  v_incoming_extra := v_incoming_extra - array(
    select jsonb_object_keys(v_locks)
    intersect
    select jsonb_object_keys(v_incoming_extra)
  );

  -- ── people (upsert com locks) ────────────────────────────────────
  insert into public.people (phone, name, email, birth_date, lat, lng, extra_data, identified_at)
  values (
    v_phone,
    nullif(payload->>'name', ''),
    nullif(payload->>'email', ''),
    v_birth_date,
    (payload->>'lat')::double precision,
    (payload->>'lng')::double precision,
    v_incoming_extra,
    now()
  )
  on conflict (phone) where (deleted_at is null)
  do update set
    name = case
      when v_locks ? 'name' then people.name
      else coalesce(nullif(excluded.name, ''), people.name)
    end,
    email = case
      when v_locks ? 'email' then people.email
      else coalesce(nullif(excluded.email, ''), people.email)
    end,
    birth_date = case
      when v_locks ? 'birth_date' then people.birth_date
      else coalesce(excluded.birth_date, people.birth_date)
    end,
    phone = case
      when v_locks ? 'phone' then people.phone
      else people.phone
    end,
    lat  = coalesce(excluded.lat, people.lat),
    lng  = coalesce(excluded.lng, people.lng),
    extra_data    = people.extra_data || excluded.extra_data,
    identified_at = coalesce(people.identified_at, now())
  returning id into v_person_id;

  -- ── job (idempotente via submission_id) ───────────────────────────
  insert into public.jobs (person_id, body_region, service_type, artist, extra_data)
  values (
    v_person_id,
    nullif(trim(coalesce(payload->>'body_region', '')), ''),
    v_service_type,
    v_artist,
    jsonb_build_object('submission_id', v_submission_id, 'created_by', 'form_anamnese')
  )
  on conflict ((extra_data ->> 'submission_id'))
    where (extra_data ? 'submission_id' and deleted_at is null)
  do nothing
  returning id into v_job_id;

  if v_job_id is null then
    select id into v_job_id
    from public.jobs
    where extra_data ->> 'submission_id' = v_submission_id
      and deleted_at is null;

    return jsonb_build_object(
      'status', 'ok', 'person_id', v_person_id,
      'job_id', v_job_id, 'duplicate', true
    );
  end if;

  -- ── clinical_records ──────────────────────────────────────────────
  v_clinical := coalesce(payload->'clinical', '{}'::jsonb);

  insert into public.clinical_records (
    person_id, job_id,
    has_allergies, allergies_detail,
    takes_medication, medications_detail,
    has_diabetes,
    has_skin_condition, skin_condition_detail,
    pregnancy_status, health_notes, recent_substances
  )
  values (
    v_person_id, v_job_id,
    (v_clinical->>'has_allergies')::boolean,
    nullif(trim(coalesce(v_clinical->>'allergies_detail', '')), ''),
    (v_clinical->>'takes_medication')::boolean,
    nullif(trim(coalesce(v_clinical->>'medications_detail', '')), ''),
    (v_clinical->>'has_diabetes')::boolean,
    (v_clinical->>'has_skin_condition')::boolean,
    nullif(trim(coalesce(v_clinical->>'skin_condition_detail', '')), ''),
    nullif(v_clinical->>'pregnancy_status', ''),
    nullif(trim(coalesce(v_clinical->>'health_notes', '')), ''),
    nullif(v_clinical->>'recent_substances', '')
  );

  -- ── consents ──────────────────────────────────────────────────────
  for v_consent in select * from jsonb_array_elements(coalesce(payload->'consents', '[]'::jsonb))
  loop
    if (v_consent->>'policy_version') is null then
      raise exception 'consent_policy_version_required';
    end if;

    insert into public.consents (person_id, job_id, consent_type, granted, valid_until, source, policy_version)
    values (
      v_person_id,
      case when (v_consent->>'type') in ('procedure', 'health') then v_job_id else null end,
      (v_consent->>'type')::public.consent_type,
      (v_consent->>'granted')::boolean,
      case when v_consent ? 'valid_months'
           then now() + make_interval(months => (v_consent->>'valid_months')::int)
           else null end,
      coalesce(payload->>'source', 'form_anamnese'),
      v_consent->>'policy_version'
    );
  end loop;

  -- ── motivation ────────────────────────────────────────────────────
  v_motivation := nullif(trim(coalesce(payload->>'motivation', '')), '');
  if v_motivation is not null then
    insert into public.motivations (person_id, job_id, content, source)
    values (v_person_id, v_job_id, v_motivation, coalesce(payload->>'source', 'form_anamnese'));
  end if;

  -- ── event ─────────────────────────────────────────────────────────
  insert into public.events (person_id, job_id, event_type, source, payload)
  values (
    v_person_id, v_job_id,
    'form.anamnese_submitted',
    coalesce(payload->>'source', 'form_anamnese'),
    jsonb_build_object(
      'mode', coalesce(payload->>'mode', 'unknown'),
      'locked_fields_ignored', (select array_agg(k) from jsonb_object_keys(v_locks) k),
      'service_type', v_service_type,
      'artist', v_artist
    )
  );

  return jsonb_build_object(
    'status', 'ok', 'person_id', v_person_id,
    'job_id', v_job_id, 'duplicate', false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_cadastro(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
  v_phone         text;
  v_submission_id text;
  v_birth_date    date;
  v_person_id     uuid;
  v_locks         jsonb;
  v_incoming_extra jsonb;
  v_consent       jsonb;
  v_motivation    text;
begin
  -- ── validações ────────────────────────────────────────────────────
  v_phone := payload->>'phone';
  if v_phone is null or v_phone !~ '^\+[1-9]\d{7,14}$' then
    raise exception 'invalid_phone';
  end if;

  v_submission_id := payload->>'submission_id';
  if v_submission_id is null or v_submission_id !~
     '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'invalid_submission_id';
  end if;

  -- ── idempotência (curto-circuito antes de qualquer write) ────────
  -- events.payload qualificado: 'payload' também é parâmetro da função.
  v_person_id := null;
  select person_id into v_person_id
  from public.events
  where event_type = 'form.cadastro_submitted'
    and events.payload->>'submission_id' = v_submission_id
  limit 1;

  if v_person_id is not null then
    return jsonb_build_object(
      'status', 'ok',
      'person_id', v_person_id,
      'duplicate', true
    );
  end if;

  -- ── validação de idade ───────────────────────────────────────────
  v_birth_date := nullif(payload->>'birth_date', '')::date;

  if v_birth_date is not null then
    if extract(year from age(current_date, v_birth_date)) < 18 then
      raise exception 'minor_not_allowed';
    end if;
  end if;

  -- ── LER LOCKS EXISTENTES ─────────────────────────────────────────
  select coalesce(extra_data->'admin_locks', '{}'::jsonb)
  into v_locks
  from public.people
  where phone = v_phone and deleted_at is null;

  v_locks := coalesce(v_locks, '{}'::jsonb);
  v_incoming_extra := coalesce(payload->'extra_data', '{}'::jsonb);

  v_incoming_extra := v_incoming_extra - array(
    select jsonb_object_keys(v_locks)
    intersect
    select jsonb_object_keys(v_incoming_extra)
  );

  -- ── people (upsert com locks) ────────────────────────────────────
  insert into public.people (phone, name, email, birth_date, lat, lng, extra_data, identified_at)
  values (
    v_phone,
    nullif(payload->>'name', ''),
    nullif(payload->>'email', ''),
    v_birth_date,
    (payload->>'lat')::double precision,
    (payload->>'lng')::double precision,
    v_incoming_extra,
    now()
  )
  on conflict (phone) where (deleted_at is null)
  do update set
    name = case
      when v_locks ? 'name' then people.name
      else coalesce(nullif(excluded.name, ''), people.name)
    end,
    email = case
      when v_locks ? 'email' then people.email
      else coalesce(nullif(excluded.email, ''), people.email)
    end,
    birth_date = case
      when v_locks ? 'birth_date' then people.birth_date
      else coalesce(excluded.birth_date, people.birth_date)
    end,
    phone = case
      when v_locks ? 'phone' then people.phone
      else people.phone
    end,
    lat  = coalesce(excluded.lat, people.lat),
    lng  = coalesce(excluded.lng, people.lng),
    extra_data    = people.extra_data || excluded.extra_data,
    identified_at = coalesce(people.identified_at, now())
  returning id into v_person_id;

  -- ── consents (append-only) ───────────────────────────────────────
  for v_consent in select * from jsonb_array_elements(coalesce(payload->'consents', '[]'::jsonb))
  loop
    insert into public.consents (person_id, consent_type, granted, valid_until, source, policy_version)
    values (
      v_person_id,
      (v_consent->>'type')::public.consent_type,
      (v_consent->>'granted')::boolean,
      case when v_consent ? 'valid_months'
           then now() + make_interval(months => (v_consent->>'valid_months')::int)
           else null end,
      coalesce(payload->>'source', 'form_cadastro'),
      coalesce(v_consent->>'policy_version', 'cadastro-v1-2026-07')
    );
  end loop;

  -- ── motivation (append-only, job_id null pro /cadastro) ─────────
  v_motivation := nullif(trim(coalesce(payload->>'motivation', '')), '');
  if v_motivation is not null then
    insert into public.motivations (person_id, job_id, content, source)
    values (v_person_id, null, v_motivation, coalesce(payload->>'source', 'form_cadastro'));
  end if;

  -- ── event (com submission_id no payload) ─────────────────────────
  insert into public.events (person_id, event_type, source, payload)
  values (
    v_person_id,
    'form.cadastro_submitted',
    coalesce(payload->>'source', 'form_cadastro'),
    jsonb_build_object(
      'mode', coalesce(payload->>'mode', 'unknown'),
      'locked_fields_ignored', (select array_agg(k) from jsonb_object_keys(v_locks) k),
      'submission_id', v_submission_id
    )
  );

  return jsonb_build_object('status', 'ok', 'person_id', v_person_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_people_location()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.lat is not null and new.lng is not null then
    new.location = st_setsrid(st_makepoint(new.lng, new.lat), 4326)::geography;
  else
    new.location = null;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.uuid_generate_v7()
 RETURNS uuid
 LANGUAGE sql
AS $function$
  select encode(
    set_bit(
      set_bit(
        overlay(
          uuid_send(gen_random_uuid())
          placing substring(
            int8send(floor(extract(epoch from clock_timestamp()) * 1000)::bigint)
            from 3
          )
          from 1 for 6
        ),
        52, 1
      ),
      53, 1
    ),
    'hex'
  )::uuid;
$function$;

-- 4. tabelas
create table "public"."calendar_events" (
  "id" uuid default uuid_generate_v7() not null,
  "source_id" uuid not null,
  "external_id" text not null,
  "title" text,
  "description" text,
  "starts_at" timestamp with time zone not null,
  "ends_at" timestamp with time zone,
  "all_day" boolean default false not null,
  "status" text default 'confirmed'::text not null,
  "origin" text not null,
  "creator_email" text,
  "category" text default 'outros'::text not null,
  "artist" text,
  "meta_source" jsonb default '{}'::jsonb not null,
  "person_id" uuid,
  "match_source" text,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "service_type" text
);

create table "public"."calendar_sources" (
  "id" uuid default uuid_generate_v7() not null,
  "provider" text not null,
  "external_id" text not null,
  "label" text not null,
  "is_active" boolean default true not null,
  "sync_token" text,
  "last_synced_at" timestamp with time zone,
  "created_at" timestamp with time zone default now() not null
);

create table "public"."clinical_records" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "job_id" uuid,
  "has_allergies" boolean,
  "allergies_detail" text,
  "takes_medication" boolean,
  "medications_detail" text,
  "has_diabetes" boolean,
  "has_skin_condition" boolean,
  "skin_condition_detail" text,
  "pregnancy_status" text,
  "health_notes" text,
  "recent_substances" text,
  "filled_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null
);

create table "public"."consents" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "job_id" uuid,
  "consent_type" consent_type not null,
  "granted" boolean not null,
  "valid_until" timestamp with time zone,
  "source" text,
  "notes" text,
  "granted_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null,
  "policy_version" text not null
);

create table "public"."customer_segments_snapshot" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "snapshot_month" date not null,
  "lifecycle_stage" lifecycle_stage not null,
  "rfm_segment" text,
  "ltv" numeric(10,2),
  "jobs_count" integer default 0 not null,
  "jobs_executed_count" integer default 0 not null,
  "recency_days" integer,
  "frequency_count" integer,
  "monetary_total" numeric(10,2),
  "created_at" timestamp with time zone default now() not null
);

create table "public"."events" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid,
  "anonymous_id" text,
  "job_id" uuid,
  "event_type" text not null,
  "source" text,
  "payload" jsonb default '{}'::jsonb not null,
  "occurred_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null,
  "actor_id" uuid
);

create table "public"."identity_links" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "anonymous_id" text not null,
  "source" text,
  "linked_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null
);

create table "public"."jobs" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "status" job_status default 'quoted'::job_status not null,
  "quoted_price" numeric(10,2),
  "final_price" numeric(10,2),
  "quoted_at" timestamp with time zone,
  "confirmed_at" timestamp with time zone,
  "executed_at" timestamp with time zone,
  "cancelled_at" timestamp with time zone,
  "description" text,
  "body_region" text,
  "style" text,
  "size_cm" numeric(5,1),
  "extra_data" jsonb default '{}'::jsonb not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "deleted_at" timestamp with time zone,
  "scheduled_at" timestamp with time zone,
  "service_type" text default 'tattoo'::text not null,
  "artist" text default 'julio'::text not null,
  "session_number" integer,
  "session_total" integer,
  "parent_job_id" uuid,
  "deposit_amount" numeric,
  "deposit_kept" boolean default false not null
);

create table "public"."lifecycle_transitions" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "from_stage" lifecycle_stage,
  "to_stage" lifecycle_stage not null,
  "changed_by" uuid,
  "reason" text,
  "changed_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null
);

create table "public"."motivations" (
  "id" uuid default uuid_generate_v7() not null,
  "person_id" uuid not null,
  "job_id" uuid,
  "content" text not null,
  "source" text,
  "recorded_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null
);

create table "public"."people" (
  "id" uuid default uuid_generate_v7() not null,
  "phone" text not null,
  "name" text,
  "email" text,
  "birth_date" date,
  "lifecycle_stage" lifecycle_stage default 'lead'::lifecycle_stage not null,
  "vip_flag" boolean default false not null,
  "difficult_flag" boolean default false not null,
  "lat" double precision,
  "lng" double precision,
  "location" geography(Point,4326),
  "extra_data" jsonb default '{}'::jsonb not null,
  "identified_at" timestamp with time zone,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "deleted_at" timestamp with time zone,
  "tags" text[] default '{}'::text[] not null
);

create table "public"."tags" (
  "id" uuid default uuid_generate_v7() not null,
  "name" text not null,
  "slug" text not null,
  "color" text not null,
  "is_active" boolean default true not null,
  "created_at" timestamp with time zone default now() not null
);

create table "public"."user_roles" (
  "id" uuid default uuid_generate_v7() not null,
  "user_id" uuid not null,
  "role" user_role default 'viewer'::user_role not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null
);

-- 5. constraints
alter table "public"."calendar_events" add constraint "calendar_events_pkey" PRIMARY KEY (id);
alter table "public"."calendar_events" add constraint "calendar_events_source_external_unique" UNIQUE (source_id, external_id);
alter table "public"."calendar_events" add constraint "calendar_events_category_check" CHECK ((category = ANY (ARRAY['sessao'::text, 'outros'::text])));
alter table "public"."calendar_events" add constraint "calendar_events_match_source_check" CHECK ((match_source = ANY (ARRAY['phone'::text, 'manual'::text])));
alter table "public"."calendar_events" add constraint "calendar_events_origin_check" CHECK ((origin = ANY (ARRAY['google'::text, 'crm'::text])));
alter table "public"."calendar_events" add constraint "calendar_events_service_type_check" CHECK ((service_type = ANY (ARRAY['tattoo'::text, 'piercing'::text])));
alter table "public"."calendar_events" add constraint "calendar_events_status_check" CHECK ((status = ANY (ARRAY['confirmed'::text, 'cancelled'::text])));
alter table "public"."calendar_sources" add constraint "calendar_sources_pkey" PRIMARY KEY (id);
alter table "public"."calendar_sources" add constraint "calendar_sources_provider_external_unique" UNIQUE (provider, external_id);
alter table "public"."calendar_sources" add constraint "calendar_sources_provider_check" CHECK ((provider = 'google'::text));
alter table "public"."clinical_records" add constraint "clinical_records_pkey" PRIMARY KEY (id);
alter table "public"."clinical_records" add constraint "clinical_pregnancy_valid" CHECK (((pregnancy_status IS NULL) OR (pregnancy_status = ANY (ARRAY['pregnant'::text, 'breastfeeding'::text, 'no'::text, 'prefer_not_say'::text, 'not_applicable'::text]))));
alter table "public"."clinical_records" add constraint "clinical_substances_valid" CHECK (((recent_substances IS NULL) OR (recent_substances = ANY (ARRAY['will_not'::text, 'will'::text, 'discuss_in_session'::text]))));
alter table "public"."consents" add constraint "consents_pkey" PRIMARY KEY (id);
alter table "public"."customer_segments_snapshot" add constraint "customer_segments_snapshot_pkey" PRIMARY KEY (id);
alter table "public"."customer_segments_snapshot" add constraint "snapshot_jobs_count_non_negative" CHECK (((jobs_count >= 0) AND (jobs_executed_count >= 0)));
alter table "public"."customer_segments_snapshot" add constraint "snapshot_ltv_non_negative" CHECK (((ltv IS NULL) OR (ltv >= (0)::numeric)));
alter table "public"."customer_segments_snapshot" add constraint "snapshot_month_first_day" CHECK ((snapshot_month = (date_trunc('month'::text, (snapshot_month)::timestamp with time zone))::date));
alter table "public"."events" add constraint "events_pkey" PRIMARY KEY (id);
alter table "public"."events" add constraint "events_event_type_not_blank" CHECK ((length(TRIM(BOTH FROM event_type)) > 0));
alter table "public"."events" add constraint "events_has_identifier" CHECK (((person_id IS NOT NULL) OR (anonymous_id IS NOT NULL)));
alter table "public"."identity_links" add constraint "identity_links_pkey" PRIMARY KEY (id);
alter table "public"."identity_links" add constraint "identity_links_anonymous_id_not_blank" CHECK ((length(TRIM(BOTH FROM anonymous_id)) > 0));
alter table "public"."jobs" add constraint "jobs_pkey" PRIMARY KEY (id);
alter table "public"."jobs" add constraint "jobs_deposit_amount_non_negative" CHECK (((deposit_amount IS NULL) OR (deposit_amount >= (0)::numeric)));
alter table "public"."jobs" add constraint "jobs_deposit_kept_valid" CHECK (((NOT deposit_kept) OR ((status = 'cancelled'::job_status) AND (deposit_amount IS NOT NULL) AND (deposit_amount > (0)::numeric))));
alter table "public"."jobs" add constraint "jobs_final_price_non_negative" CHECK (((final_price IS NULL) OR (final_price >= (0)::numeric)));
alter table "public"."jobs" add constraint "jobs_parent_not_self" CHECK (((parent_job_id IS NULL) OR (parent_job_id <> id)));
alter table "public"."jobs" add constraint "jobs_parent_requires_session" CHECK (((parent_job_id IS NULL) OR ((session_number IS NOT NULL) AND (session_number >= 2))));
alter table "public"."jobs" add constraint "jobs_quoted_price_non_negative" CHECK (((quoted_price IS NULL) OR (quoted_price >= (0)::numeric)));
alter table "public"."jobs" add constraint "jobs_service_type_check" CHECK ((service_type = ANY (ARRAY['tattoo'::text, 'piercing'::text])));
alter table "public"."jobs" add constraint "jobs_session_number_positive" CHECK (((session_number IS NULL) OR (session_number >= 1)));
alter table "public"."jobs" add constraint "jobs_session_total_valid" CHECK (((session_total IS NULL) OR ((session_number IS NOT NULL) AND (parent_job_id IS NULL) AND (session_total >= session_number))));
alter table "public"."jobs" add constraint "jobs_size_non_negative" CHECK (((size_cm IS NULL) OR (size_cm >= (0)::numeric)));
alter table "public"."lifecycle_transitions" add constraint "lifecycle_transitions_pkey" PRIMARY KEY (id);
alter table "public"."lifecycle_transitions" add constraint "lifecycle_transitions_stages_differ" CHECK (((from_stage IS NULL) OR (from_stage <> to_stage)));
alter table "public"."motivations" add constraint "motivations_pkey" PRIMARY KEY (id);
alter table "public"."motivations" add constraint "motivations_content_not_blank" CHECK ((length(TRIM(BOTH FROM content)) > 0));
alter table "public"."people" add constraint "people_pkey" PRIMARY KEY (id);
alter table "public"."people" add constraint "people_email_format" CHECK (((email IS NULL) OR (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text)));
alter table "public"."people" add constraint "people_lat_range" CHECK (((lat IS NULL) OR ((lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision))));
alter table "public"."people" add constraint "people_lng_range" CHECK (((lng IS NULL) OR ((lng >= ('-180'::integer)::double precision) AND (lng <= (180)::double precision))));
alter table "public"."people" add constraint "people_phone_not_blank" CHECK ((length(TRIM(BOTH FROM phone)) > 0));
alter table "public"."tags" add constraint "tags_pkey" PRIMARY KEY (id);
alter table "public"."tags" add constraint "tags_slug_key" UNIQUE (slug);
alter table "public"."user_roles" add constraint "user_roles_pkey" PRIMARY KEY (id);
alter table "public"."calendar_events" add constraint "calendar_events_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id);
alter table "public"."calendar_events" add constraint "calendar_events_source_id_fkey" FOREIGN KEY (source_id) REFERENCES calendar_sources(id);
alter table "public"."clinical_records" add constraint "clinical_records_job_id_fkey" FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table "public"."clinical_records" add constraint "clinical_records_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE RESTRICT;
alter table "public"."consents" add constraint "consents_job_id_fkey" FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table "public"."consents" add constraint "consents_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE RESTRICT;
alter table "public"."customer_segments_snapshot" add constraint "customer_segments_snapshot_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE;
alter table "public"."events" add constraint "events_job_id_fkey" FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table "public"."events" add constraint "events_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE SET NULL;
alter table "public"."identity_links" add constraint "identity_links_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE;
alter table "public"."jobs" add constraint "jobs_parent_job_id_fkey" FOREIGN KEY (parent_job_id) REFERENCES jobs(id) ON DELETE RESTRICT;
alter table "public"."jobs" add constraint "jobs_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE RESTRICT;
alter table "public"."lifecycle_transitions" add constraint "lifecycle_transitions_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE;
alter table "public"."motivations" add constraint "motivations_job_id_fkey" FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table "public"."motivations" add constraint "motivations_person_id_fkey" FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE;

-- 6. índices
CREATE INDEX idx_calendar_events_person_id ON public.calendar_events USING btree (person_id);
CREATE INDEX idx_calendar_events_starts_at ON public.calendar_events USING btree (starts_at);
CREATE INDEX clinical_records_job_id_idx ON public.clinical_records USING btree (job_id) WHERE (job_id IS NOT NULL);
CREATE INDEX clinical_records_person_id_idx ON public.clinical_records USING btree (person_id, filled_at DESC);
CREATE INDEX consents_job_id_idx ON public.consents USING btree (job_id, granted_at DESC) WHERE (job_id IS NOT NULL);
CREATE INDEX consents_person_type_granted_idx ON public.consents USING btree (person_id, consent_type, granted_at DESC);
CREATE INDEX consents_type_granted_idx ON public.consents USING btree (consent_type, granted_at DESC);
CREATE INDEX snapshot_month_stage_idx ON public.customer_segments_snapshot USING btree (snapshot_month DESC, lifecycle_stage);
CREATE INDEX snapshot_person_month_desc_idx ON public.customer_segments_snapshot USING btree (person_id, snapshot_month DESC);
CREATE UNIQUE INDEX snapshot_person_month_unique ON public.customer_segments_snapshot USING btree (person_id, snapshot_month);
CREATE INDEX events_anonymous_id_occurred_at_idx ON public.events USING btree (anonymous_id, occurred_at DESC) WHERE (anonymous_id IS NOT NULL);
CREATE UNIQUE INDEX events_cadastro_submission_id_unique ON public.events USING btree (((payload ->> 'submission_id'::text))) WHERE (event_type = 'form.cadastro_submitted'::text);
CREATE INDEX events_event_type_idx ON public.events USING btree (event_type, occurred_at DESC);
CREATE INDEX events_job_id_idx ON public.events USING btree (job_id, occurred_at DESC) WHERE (job_id IS NOT NULL);
CREATE INDEX events_person_id_occurred_at_idx ON public.events USING btree (person_id, occurred_at DESC) WHERE (person_id IS NOT NULL);
CREATE INDEX events_source_idx ON public.events USING btree (source, occurred_at DESC) WHERE (source IS NOT NULL);
CREATE UNIQUE INDEX identity_links_anonymous_id_unique ON public.identity_links USING btree (anonymous_id);
CREATE INDEX identity_links_person_id_idx ON public.identity_links USING btree (person_id);
CREATE INDEX jobs_executed_at_idx ON public.jobs USING btree (executed_at DESC) WHERE ((deleted_at IS NULL) AND (executed_at IS NOT NULL));
CREATE INDEX jobs_person_id_idx ON public.jobs USING btree (person_id) WHERE (deleted_at IS NULL);
CREATE UNIQUE INDEX jobs_session_unique ON public.jobs USING btree (parent_job_id, session_number) WHERE ((parent_job_id IS NOT NULL) AND (deleted_at IS NULL));
CREATE INDEX jobs_status_idx ON public.jobs USING btree (status) WHERE (deleted_at IS NULL);
CREATE UNIQUE INDEX jobs_submission_id_unique ON public.jobs USING btree (((extra_data ->> 'submission_id'::text))) WHERE ((extra_data ? 'submission_id'::text) AND (deleted_at IS NULL));
CREATE INDEX lifecycle_transitions_person_id_idx ON public.lifecycle_transitions USING btree (person_id, changed_at DESC);
CREATE INDEX lifecycle_transitions_to_stage_idx ON public.lifecycle_transitions USING btree (to_stage, changed_at DESC);
CREATE INDEX motivations_job_id_idx ON public.motivations USING btree (job_id) WHERE (job_id IS NOT NULL);
CREATE INDEX motivations_person_id_idx ON public.motivations USING btree (person_id, recorded_at DESC);
CREATE INDEX idx_people_tags_gin ON public.people USING gin (tags);
CREATE INDEX people_email_idx ON public.people USING btree (lower(email)) WHERE ((deleted_at IS NULL) AND (email IS NOT NULL));
CREATE INDEX people_lifecycle_stage_idx ON public.people USING btree (lifecycle_stage) WHERE (deleted_at IS NULL);
CREATE INDEX people_location_gix ON public.people USING gist (location) WHERE ((deleted_at IS NULL) AND (location IS NOT NULL));
CREATE UNIQUE INDEX people_phone_unique ON public.people USING btree (phone) WHERE (deleted_at IS NULL);
CREATE UNIQUE INDEX user_roles_user_id_unique ON public.user_roles USING btree (user_id);

-- 7. triggers
CREATE TRIGGER trg_calendar_events_updated_at BEFORE UPDATE ON public.calendar_events FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER jobs_set_updated_at BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER people_set_updated_at BEFORE UPDATE ON public.people FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER people_sync_location BEFORE INSERT OR UPDATE OF lat, lng ON public.people FOR EACH ROW EXECUTE FUNCTION sync_people_location();
CREATE TRIGGER user_roles_set_updated_at BEFORE UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 8. views
create view "public"."v_person_last_interaction" with (security_invoker=on) as
WITH classified AS (
         SELECT e.person_id,
            e.event_type,
            e.occurred_at,
                CASE
                    WHEN e.event_type ~~ 'form.%'::text THEN 'customer'::text
                    WHEN e.event_type ~~ 'admin.%'::text THEN 'admin'::text
                    ELSE 'operational'::text
                END AS klass
           FROM events e
          WHERE e.person_id IS NOT NULL
        ), ranked AS (
         SELECT DISTINCT ON (classified.person_id, classified.klass) classified.person_id,
            classified.klass,
            classified.event_type,
            classified.occurred_at
           FROM classified
          ORDER BY classified.person_id, classified.klass, classified.occurred_at DESC
        )
 SELECT p.id AS person_id,
    pick.occurred_at AS last_interaction_at,
    pick.klass AS last_interaction_class,
        CASE pick.event_type
            WHEN 'form.cadastro_submitted'::text THEN 'Cadastro enviado'::text
            WHEN 'form.anamnese_submitted'::text THEN 'Anamnese enviada'::text
            WHEN 'admin.geo_backfill'::text THEN 'Localização atualizada'::text
            WHEN 'admin.person_updated'::text THEN 'Ficha editada'::text
            WHEN 'job.created_manual'::text THEN 'Job criado'::text
            ELSE COALESCE(pick.event_type, NULL::text)
        END AS last_interaction_label
   FROM people p
     LEFT JOIN LATERAL ( SELECT r.person_id,
            r.klass,
            r.event_type,
            r.occurred_at
           FROM ranked r
          WHERE r.person_id = p.id
          ORDER BY (
                CASE r.klass
                    WHEN 'customer'::text THEN 1
                    WHEN 'operational'::text THEN 2
                    ELSE 3
                END)
         LIMIT 1) pick ON true
  WHERE p.deleted_at IS NULL;

create view "public"."v_person_operational_status" with (security_invoker=on) as
SELECT id AS person_id,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND j.status = 'confirmed'::job_status AND j.scheduled_at IS NOT NULL AND j.scheduled_at >= now())) THEN 'sessao_marcada'::text
            WHEN (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND j.status = 'confirmed'::job_status)) THEN 'agendar'::text
            WHEN (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND j.status = 'quoted'::job_status AND j.quoted_price IS NOT NULL)) THEN 'orcamento_enviado'::text
            WHEN (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND j.status = 'quoted'::job_status)) THEN 'orcar'::text
            WHEN (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND j.status = 'no_response'::job_status)) THEN 'sem_resposta'::text
            WHEN NOT (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND (j.status = ANY (ARRAY['quoted'::job_status, 'confirmed'::job_status, 'no_response'::job_status])))) AND COALESCE(( SELECT max(e.occurred_at) AS max
               FROM events e
              WHERE e.person_id = p.id), created_at) < (now() - '180 days'::interval) THEN 'inativo'::text
            WHEN (EXISTS ( SELECT 1
               FROM jobs j
              WHERE j.person_id = p.id AND j.deleted_at IS NULL AND j.status = 'executed'::job_status)) THEN 'cliente'::text
            ELSE 'novo'::text
        END AS operational_status,
    (EXISTS ( SELECT 1
           FROM jobs je
          WHERE je.person_id = p.id AND je.deleted_at IS NULL AND je.status = 'executed'::job_status)) AND (EXISTS ( SELECT 1
           FROM jobs jo
          WHERE jo.person_id = p.id AND jo.deleted_at IS NULL AND (jo.status = ANY (ARRAY['quoted'::job_status, 'confirmed'::job_status, 'no_response'::job_status])))) AS is_returning
   FROM people p
  WHERE deleted_at IS NULL;

create view "public"."v_admin_cadastros" with (security_invoker=on) as
SELECT p.id AS person_id,
    p.name,
    f_norm(p.name) AS name_norm,
    p.phone,
    regexp_replace(p.phone, '\D'::text, ''::text, 'g'::text) AS phone_digits,
    p.email,
    lower(p.email) AS email_norm,
    p.extra_data ->> 'instagram'::text AS instagram,
    NULLIF(replace(f_norm(p.extra_data ->> 'instagram'::text), '@'::text, ''::text), ''::text) AS instagram_norm,
    p.extra_data ->> 'preferred_channel'::text AS preferred_channel,
    p.extra_data ->> 'neighborhood'::text AS neighborhood,
    p.vip_flag AS is_vip,
    p.difficult_flag AS is_difficult,
    s.operational_status,
    s.is_returning,
    ns.next_session_at,
    li.last_interaction_at,
    li.last_interaction_class,
    li.last_interaction_label,
    p.created_at,
        CASE s.operational_status
            WHEN 'orcar'::text THEN 1
            WHEN 'agendar'::text THEN 2
            WHEN 'orcamento_enviado'::text THEN 3
            WHEN 'sem_resposta'::text THEN 4
            WHEN 'sessao_marcada'::text THEN 5
            WHEN 'novo'::text THEN 6
            WHEN 'cliente'::text THEN 7
            WHEN 'inativo'::text THEN 8
            ELSE 9
        END AS attention_rank
   FROM people p
     JOIN v_person_operational_status s ON s.person_id = p.id
     JOIN v_person_last_interaction li ON li.person_id = p.id
     LEFT JOIN LATERAL ( SELECT min(j.scheduled_at) AS next_session_at
           FROM jobs j
          WHERE j.person_id = p.id AND j.deleted_at IS NULL AND (j.status = ANY (ARRAY['quoted'::job_status, 'confirmed'::job_status])) AND j.scheduled_at >= now()) ns ON true
  WHERE p.deleted_at IS NULL;

-- 9. row level security
alter table "public"."calendar_events" enable row level security;
alter table "public"."calendar_sources" enable row level security;
alter table "public"."clinical_records" enable row level security;
alter table "public"."consents" enable row level security;
alter table "public"."customer_segments_snapshot" enable row level security;
alter table "public"."events" enable row level security;
alter table "public"."identity_links" enable row level security;
alter table "public"."jobs" enable row level security;
alter table "public"."lifecycle_transitions" enable row level security;
alter table "public"."motivations" enable row level security;
alter table "public"."people" enable row level security;
alter table "public"."tags" enable row level security;
alter table "public"."user_roles" enable row level security;

-- 10. policies
create policy "deny_anon_select" on "public"."calendar_events"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."calendar_events"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."calendar_events"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."calendar_events"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."calendar_sources"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."calendar_sources"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."calendar_sources"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."calendar_sources"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."clinical_records"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."clinical_records"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."clinical_records"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."clinical_records"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."consents"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."consents"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."consents"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."consents"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."customer_segments_snapshot"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."customer_segments_snapshot"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."customer_segments_snapshot"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."customer_segments_snapshot"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."events"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."events"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."events"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."events"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."identity_links"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."identity_links"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."identity_links"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."identity_links"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."jobs"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."jobs"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."jobs"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."jobs"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."lifecycle_transitions"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."lifecycle_transitions"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."lifecycle_transitions"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."lifecycle_transitions"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."motivations"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."motivations"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."motivations"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."motivations"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."people"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."people"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."people"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."people"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."tags"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."tags"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."tags"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."tags"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_anon_select" on "public"."user_roles"
  as permissive
  for select
  to 
  using (false);
create policy "deny_anon_write" on "public"."user_roles"
  as permissive
  for all
  to 
  using (false)
  with check (false);
create policy "deny_authenticated_select" on "public"."user_roles"
  as permissive
  for select
  to 
  using (false);
create policy "deny_authenticated_write" on "public"."user_roles"
  as permissive
  for all
  to 
  using (false)
  with check (false);

-- 11. grants
revoke all on table "public"."calendar_events" from public, anon, authenticated, service_role;
grant delete on table "public"."calendar_events" to postgres;
grant insert on table "public"."calendar_events" to postgres;
grant maintain on table "public"."calendar_events" to postgres;
grant references on table "public"."calendar_events" to postgres;
grant select on table "public"."calendar_events" to postgres;
grant trigger on table "public"."calendar_events" to postgres;
grant truncate on table "public"."calendar_events" to postgres;
grant update on table "public"."calendar_events" to postgres;
grant delete on table "public"."calendar_events" to service_role;
grant insert on table "public"."calendar_events" to service_role;
grant maintain on table "public"."calendar_events" to service_role;
grant references on table "public"."calendar_events" to service_role;
grant select on table "public"."calendar_events" to service_role;
grant trigger on table "public"."calendar_events" to service_role;
grant truncate on table "public"."calendar_events" to service_role;
grant update on table "public"."calendar_events" to service_role;
revoke all on table "public"."calendar_sources" from public, anon, authenticated, service_role;
grant delete on table "public"."calendar_sources" to postgres;
grant insert on table "public"."calendar_sources" to postgres;
grant maintain on table "public"."calendar_sources" to postgres;
grant references on table "public"."calendar_sources" to postgres;
grant select on table "public"."calendar_sources" to postgres;
grant trigger on table "public"."calendar_sources" to postgres;
grant truncate on table "public"."calendar_sources" to postgres;
grant update on table "public"."calendar_sources" to postgres;
grant delete on table "public"."calendar_sources" to service_role;
grant insert on table "public"."calendar_sources" to service_role;
grant maintain on table "public"."calendar_sources" to service_role;
grant references on table "public"."calendar_sources" to service_role;
grant select on table "public"."calendar_sources" to service_role;
grant trigger on table "public"."calendar_sources" to service_role;
grant truncate on table "public"."calendar_sources" to service_role;
grant update on table "public"."calendar_sources" to service_role;
revoke all on table "public"."clinical_records" from public, anon, authenticated, service_role;
grant delete on table "public"."clinical_records" to anon;
grant insert on table "public"."clinical_records" to anon;
grant maintain on table "public"."clinical_records" to anon;
grant references on table "public"."clinical_records" to anon;
grant select on table "public"."clinical_records" to anon;
grant trigger on table "public"."clinical_records" to anon;
grant truncate on table "public"."clinical_records" to anon;
grant update on table "public"."clinical_records" to anon;
grant delete on table "public"."clinical_records" to authenticated;
grant insert on table "public"."clinical_records" to authenticated;
grant maintain on table "public"."clinical_records" to authenticated;
grant references on table "public"."clinical_records" to authenticated;
grant select on table "public"."clinical_records" to authenticated;
grant trigger on table "public"."clinical_records" to authenticated;
grant truncate on table "public"."clinical_records" to authenticated;
grant update on table "public"."clinical_records" to authenticated;
grant delete on table "public"."clinical_records" to postgres;
grant insert on table "public"."clinical_records" to postgres;
grant maintain on table "public"."clinical_records" to postgres;
grant references on table "public"."clinical_records" to postgres;
grant select on table "public"."clinical_records" to postgres;
grant trigger on table "public"."clinical_records" to postgres;
grant truncate on table "public"."clinical_records" to postgres;
grant update on table "public"."clinical_records" to postgres;
grant delete on table "public"."clinical_records" to service_role;
grant insert on table "public"."clinical_records" to service_role;
grant maintain on table "public"."clinical_records" to service_role;
grant references on table "public"."clinical_records" to service_role;
grant select on table "public"."clinical_records" to service_role;
grant trigger on table "public"."clinical_records" to service_role;
grant truncate on table "public"."clinical_records" to service_role;
grant update on table "public"."clinical_records" to service_role;
revoke all on table "public"."consents" from public, anon, authenticated, service_role;
grant delete on table "public"."consents" to anon;
grant insert on table "public"."consents" to anon;
grant maintain on table "public"."consents" to anon;
grant references on table "public"."consents" to anon;
grant select on table "public"."consents" to anon;
grant trigger on table "public"."consents" to anon;
grant truncate on table "public"."consents" to anon;
grant update on table "public"."consents" to anon;
grant delete on table "public"."consents" to authenticated;
grant insert on table "public"."consents" to authenticated;
grant maintain on table "public"."consents" to authenticated;
grant references on table "public"."consents" to authenticated;
grant select on table "public"."consents" to authenticated;
grant trigger on table "public"."consents" to authenticated;
grant truncate on table "public"."consents" to authenticated;
grant update on table "public"."consents" to authenticated;
grant delete on table "public"."consents" to postgres;
grant insert on table "public"."consents" to postgres;
grant maintain on table "public"."consents" to postgres;
grant references on table "public"."consents" to postgres;
grant select on table "public"."consents" to postgres;
grant trigger on table "public"."consents" to postgres;
grant truncate on table "public"."consents" to postgres;
grant update on table "public"."consents" to postgres;
grant delete on table "public"."consents" to service_role;
grant insert on table "public"."consents" to service_role;
grant maintain on table "public"."consents" to service_role;
grant references on table "public"."consents" to service_role;
grant select on table "public"."consents" to service_role;
grant trigger on table "public"."consents" to service_role;
grant truncate on table "public"."consents" to service_role;
grant update on table "public"."consents" to service_role;
revoke all on table "public"."customer_segments_snapshot" from public, anon, authenticated, service_role;
grant delete on table "public"."customer_segments_snapshot" to anon;
grant insert on table "public"."customer_segments_snapshot" to anon;
grant maintain on table "public"."customer_segments_snapshot" to anon;
grant references on table "public"."customer_segments_snapshot" to anon;
grant select on table "public"."customer_segments_snapshot" to anon;
grant trigger on table "public"."customer_segments_snapshot" to anon;
grant truncate on table "public"."customer_segments_snapshot" to anon;
grant update on table "public"."customer_segments_snapshot" to anon;
grant delete on table "public"."customer_segments_snapshot" to authenticated;
grant insert on table "public"."customer_segments_snapshot" to authenticated;
grant maintain on table "public"."customer_segments_snapshot" to authenticated;
grant references on table "public"."customer_segments_snapshot" to authenticated;
grant select on table "public"."customer_segments_snapshot" to authenticated;
grant trigger on table "public"."customer_segments_snapshot" to authenticated;
grant truncate on table "public"."customer_segments_snapshot" to authenticated;
grant update on table "public"."customer_segments_snapshot" to authenticated;
grant delete on table "public"."customer_segments_snapshot" to postgres;
grant insert on table "public"."customer_segments_snapshot" to postgres;
grant maintain on table "public"."customer_segments_snapshot" to postgres;
grant references on table "public"."customer_segments_snapshot" to postgres;
grant select on table "public"."customer_segments_snapshot" to postgres;
grant trigger on table "public"."customer_segments_snapshot" to postgres;
grant truncate on table "public"."customer_segments_snapshot" to postgres;
grant update on table "public"."customer_segments_snapshot" to postgres;
grant delete on table "public"."customer_segments_snapshot" to service_role;
grant insert on table "public"."customer_segments_snapshot" to service_role;
grant maintain on table "public"."customer_segments_snapshot" to service_role;
grant references on table "public"."customer_segments_snapshot" to service_role;
grant select on table "public"."customer_segments_snapshot" to service_role;
grant trigger on table "public"."customer_segments_snapshot" to service_role;
grant truncate on table "public"."customer_segments_snapshot" to service_role;
grant update on table "public"."customer_segments_snapshot" to service_role;
revoke all on table "public"."events" from public, anon, authenticated, service_role;
grant delete on table "public"."events" to anon;
grant insert on table "public"."events" to anon;
grant maintain on table "public"."events" to anon;
grant references on table "public"."events" to anon;
grant select on table "public"."events" to anon;
grant trigger on table "public"."events" to anon;
grant truncate on table "public"."events" to anon;
grant update on table "public"."events" to anon;
grant delete on table "public"."events" to authenticated;
grant insert on table "public"."events" to authenticated;
grant maintain on table "public"."events" to authenticated;
grant references on table "public"."events" to authenticated;
grant select on table "public"."events" to authenticated;
grant trigger on table "public"."events" to authenticated;
grant truncate on table "public"."events" to authenticated;
grant update on table "public"."events" to authenticated;
grant delete on table "public"."events" to postgres;
grant insert on table "public"."events" to postgres;
grant maintain on table "public"."events" to postgres;
grant references on table "public"."events" to postgres;
grant select on table "public"."events" to postgres;
grant trigger on table "public"."events" to postgres;
grant truncate on table "public"."events" to postgres;
grant update on table "public"."events" to postgres;
grant delete on table "public"."events" to service_role;
grant insert on table "public"."events" to service_role;
grant maintain on table "public"."events" to service_role;
grant references on table "public"."events" to service_role;
grant select on table "public"."events" to service_role;
grant trigger on table "public"."events" to service_role;
grant truncate on table "public"."events" to service_role;
grant update on table "public"."events" to service_role;
revoke all on table "public"."identity_links" from public, anon, authenticated, service_role;
grant delete on table "public"."identity_links" to anon;
grant insert on table "public"."identity_links" to anon;
grant maintain on table "public"."identity_links" to anon;
grant references on table "public"."identity_links" to anon;
grant select on table "public"."identity_links" to anon;
grant trigger on table "public"."identity_links" to anon;
grant truncate on table "public"."identity_links" to anon;
grant update on table "public"."identity_links" to anon;
grant delete on table "public"."identity_links" to authenticated;
grant insert on table "public"."identity_links" to authenticated;
grant maintain on table "public"."identity_links" to authenticated;
grant references on table "public"."identity_links" to authenticated;
grant select on table "public"."identity_links" to authenticated;
grant trigger on table "public"."identity_links" to authenticated;
grant truncate on table "public"."identity_links" to authenticated;
grant update on table "public"."identity_links" to authenticated;
grant delete on table "public"."identity_links" to postgres;
grant insert on table "public"."identity_links" to postgres;
grant maintain on table "public"."identity_links" to postgres;
grant references on table "public"."identity_links" to postgres;
grant select on table "public"."identity_links" to postgres;
grant trigger on table "public"."identity_links" to postgres;
grant truncate on table "public"."identity_links" to postgres;
grant update on table "public"."identity_links" to postgres;
grant delete on table "public"."identity_links" to service_role;
grant insert on table "public"."identity_links" to service_role;
grant maintain on table "public"."identity_links" to service_role;
grant references on table "public"."identity_links" to service_role;
grant select on table "public"."identity_links" to service_role;
grant trigger on table "public"."identity_links" to service_role;
grant truncate on table "public"."identity_links" to service_role;
grant update on table "public"."identity_links" to service_role;
revoke all on table "public"."jobs" from public, anon, authenticated, service_role;
grant delete on table "public"."jobs" to anon;
grant insert on table "public"."jobs" to anon;
grant maintain on table "public"."jobs" to anon;
grant references on table "public"."jobs" to anon;
grant select on table "public"."jobs" to anon;
grant trigger on table "public"."jobs" to anon;
grant truncate on table "public"."jobs" to anon;
grant update on table "public"."jobs" to anon;
grant delete on table "public"."jobs" to authenticated;
grant insert on table "public"."jobs" to authenticated;
grant maintain on table "public"."jobs" to authenticated;
grant references on table "public"."jobs" to authenticated;
grant select on table "public"."jobs" to authenticated;
grant trigger on table "public"."jobs" to authenticated;
grant truncate on table "public"."jobs" to authenticated;
grant update on table "public"."jobs" to authenticated;
grant delete on table "public"."jobs" to postgres;
grant insert on table "public"."jobs" to postgres;
grant maintain on table "public"."jobs" to postgres;
grant references on table "public"."jobs" to postgres;
grant select on table "public"."jobs" to postgres;
grant trigger on table "public"."jobs" to postgres;
grant truncate on table "public"."jobs" to postgres;
grant update on table "public"."jobs" to postgres;
grant delete on table "public"."jobs" to service_role;
grant insert on table "public"."jobs" to service_role;
grant maintain on table "public"."jobs" to service_role;
grant references on table "public"."jobs" to service_role;
grant select on table "public"."jobs" to service_role;
grant trigger on table "public"."jobs" to service_role;
grant truncate on table "public"."jobs" to service_role;
grant update on table "public"."jobs" to service_role;
revoke all on table "public"."lifecycle_transitions" from public, anon, authenticated, service_role;
grant delete on table "public"."lifecycle_transitions" to anon;
grant insert on table "public"."lifecycle_transitions" to anon;
grant maintain on table "public"."lifecycle_transitions" to anon;
grant references on table "public"."lifecycle_transitions" to anon;
grant select on table "public"."lifecycle_transitions" to anon;
grant trigger on table "public"."lifecycle_transitions" to anon;
grant truncate on table "public"."lifecycle_transitions" to anon;
grant update on table "public"."lifecycle_transitions" to anon;
grant delete on table "public"."lifecycle_transitions" to authenticated;
grant insert on table "public"."lifecycle_transitions" to authenticated;
grant maintain on table "public"."lifecycle_transitions" to authenticated;
grant references on table "public"."lifecycle_transitions" to authenticated;
grant select on table "public"."lifecycle_transitions" to authenticated;
grant trigger on table "public"."lifecycle_transitions" to authenticated;
grant truncate on table "public"."lifecycle_transitions" to authenticated;
grant update on table "public"."lifecycle_transitions" to authenticated;
grant delete on table "public"."lifecycle_transitions" to postgres;
grant insert on table "public"."lifecycle_transitions" to postgres;
grant maintain on table "public"."lifecycle_transitions" to postgres;
grant references on table "public"."lifecycle_transitions" to postgres;
grant select on table "public"."lifecycle_transitions" to postgres;
grant trigger on table "public"."lifecycle_transitions" to postgres;
grant truncate on table "public"."lifecycle_transitions" to postgres;
grant update on table "public"."lifecycle_transitions" to postgres;
grant delete on table "public"."lifecycle_transitions" to service_role;
grant insert on table "public"."lifecycle_transitions" to service_role;
grant maintain on table "public"."lifecycle_transitions" to service_role;
grant references on table "public"."lifecycle_transitions" to service_role;
grant select on table "public"."lifecycle_transitions" to service_role;
grant trigger on table "public"."lifecycle_transitions" to service_role;
grant truncate on table "public"."lifecycle_transitions" to service_role;
grant update on table "public"."lifecycle_transitions" to service_role;
revoke all on table "public"."motivations" from public, anon, authenticated, service_role;
grant delete on table "public"."motivations" to anon;
grant insert on table "public"."motivations" to anon;
grant maintain on table "public"."motivations" to anon;
grant references on table "public"."motivations" to anon;
grant select on table "public"."motivations" to anon;
grant trigger on table "public"."motivations" to anon;
grant truncate on table "public"."motivations" to anon;
grant update on table "public"."motivations" to anon;
grant delete on table "public"."motivations" to authenticated;
grant insert on table "public"."motivations" to authenticated;
grant maintain on table "public"."motivations" to authenticated;
grant references on table "public"."motivations" to authenticated;
grant select on table "public"."motivations" to authenticated;
grant trigger on table "public"."motivations" to authenticated;
grant truncate on table "public"."motivations" to authenticated;
grant update on table "public"."motivations" to authenticated;
grant delete on table "public"."motivations" to postgres;
grant insert on table "public"."motivations" to postgres;
grant maintain on table "public"."motivations" to postgres;
grant references on table "public"."motivations" to postgres;
grant select on table "public"."motivations" to postgres;
grant trigger on table "public"."motivations" to postgres;
grant truncate on table "public"."motivations" to postgres;
grant update on table "public"."motivations" to postgres;
grant delete on table "public"."motivations" to service_role;
grant insert on table "public"."motivations" to service_role;
grant maintain on table "public"."motivations" to service_role;
grant references on table "public"."motivations" to service_role;
grant select on table "public"."motivations" to service_role;
grant trigger on table "public"."motivations" to service_role;
grant truncate on table "public"."motivations" to service_role;
grant update on table "public"."motivations" to service_role;
revoke all on table "public"."people" from public, anon, authenticated, service_role;
grant delete on table "public"."people" to anon;
grant insert on table "public"."people" to anon;
grant maintain on table "public"."people" to anon;
grant references on table "public"."people" to anon;
grant select on table "public"."people" to anon;
grant trigger on table "public"."people" to anon;
grant truncate on table "public"."people" to anon;
grant update on table "public"."people" to anon;
grant delete on table "public"."people" to authenticated;
grant insert on table "public"."people" to authenticated;
grant maintain on table "public"."people" to authenticated;
grant references on table "public"."people" to authenticated;
grant select on table "public"."people" to authenticated;
grant trigger on table "public"."people" to authenticated;
grant truncate on table "public"."people" to authenticated;
grant update on table "public"."people" to authenticated;
grant delete on table "public"."people" to postgres;
grant insert on table "public"."people" to postgres;
grant maintain on table "public"."people" to postgres;
grant references on table "public"."people" to postgres;
grant select on table "public"."people" to postgres;
grant trigger on table "public"."people" to postgres;
grant truncate on table "public"."people" to postgres;
grant update on table "public"."people" to postgres;
grant delete on table "public"."people" to service_role;
grant insert on table "public"."people" to service_role;
grant maintain on table "public"."people" to service_role;
grant references on table "public"."people" to service_role;
grant select on table "public"."people" to service_role;
grant trigger on table "public"."people" to service_role;
grant truncate on table "public"."people" to service_role;
grant update on table "public"."people" to service_role;
revoke all on table "public"."tags" from public, anon, authenticated, service_role;
grant delete on table "public"."tags" to postgres;
grant insert on table "public"."tags" to postgres;
grant maintain on table "public"."tags" to postgres;
grant references on table "public"."tags" to postgres;
grant select on table "public"."tags" to postgres;
grant trigger on table "public"."tags" to postgres;
grant truncate on table "public"."tags" to postgres;
grant update on table "public"."tags" to postgres;
grant delete on table "public"."tags" to service_role;
grant insert on table "public"."tags" to service_role;
grant maintain on table "public"."tags" to service_role;
grant references on table "public"."tags" to service_role;
grant select on table "public"."tags" to service_role;
grant trigger on table "public"."tags" to service_role;
grant truncate on table "public"."tags" to service_role;
grant update on table "public"."tags" to service_role;
revoke all on table "public"."user_roles" from public, anon, authenticated, service_role;
grant delete on table "public"."user_roles" to anon;
grant insert on table "public"."user_roles" to anon;
grant maintain on table "public"."user_roles" to anon;
grant references on table "public"."user_roles" to anon;
grant select on table "public"."user_roles" to anon;
grant trigger on table "public"."user_roles" to anon;
grant truncate on table "public"."user_roles" to anon;
grant update on table "public"."user_roles" to anon;
grant delete on table "public"."user_roles" to authenticated;
grant insert on table "public"."user_roles" to authenticated;
grant maintain on table "public"."user_roles" to authenticated;
grant references on table "public"."user_roles" to authenticated;
grant select on table "public"."user_roles" to authenticated;
grant trigger on table "public"."user_roles" to authenticated;
grant truncate on table "public"."user_roles" to authenticated;
grant update on table "public"."user_roles" to authenticated;
grant delete on table "public"."user_roles" to postgres;
grant insert on table "public"."user_roles" to postgres;
grant maintain on table "public"."user_roles" to postgres;
grant references on table "public"."user_roles" to postgres;
grant select on table "public"."user_roles" to postgres;
grant trigger on table "public"."user_roles" to postgres;
grant truncate on table "public"."user_roles" to postgres;
grant update on table "public"."user_roles" to postgres;
grant delete on table "public"."user_roles" to service_role;
grant insert on table "public"."user_roles" to service_role;
grant maintain on table "public"."user_roles" to service_role;
grant references on table "public"."user_roles" to service_role;
grant select on table "public"."user_roles" to service_role;
grant trigger on table "public"."user_roles" to service_role;
grant truncate on table "public"."user_roles" to service_role;
grant update on table "public"."user_roles" to service_role;

revoke all on table "public"."v_person_last_interaction" from public, anon, authenticated, service_role;
grant delete on table "public"."v_person_last_interaction" to postgres;
grant insert on table "public"."v_person_last_interaction" to postgres;
grant maintain on table "public"."v_person_last_interaction" to postgres;
grant references on table "public"."v_person_last_interaction" to postgres;
grant select on table "public"."v_person_last_interaction" to postgres;
grant trigger on table "public"."v_person_last_interaction" to postgres;
grant truncate on table "public"."v_person_last_interaction" to postgres;
grant update on table "public"."v_person_last_interaction" to postgres;
grant delete on table "public"."v_person_last_interaction" to service_role;
grant insert on table "public"."v_person_last_interaction" to service_role;
grant maintain on table "public"."v_person_last_interaction" to service_role;
grant references on table "public"."v_person_last_interaction" to service_role;
grant select on table "public"."v_person_last_interaction" to service_role;
grant trigger on table "public"."v_person_last_interaction" to service_role;
grant truncate on table "public"."v_person_last_interaction" to service_role;
grant update on table "public"."v_person_last_interaction" to service_role;
revoke all on table "public"."v_person_operational_status" from public, anon, authenticated, service_role;
grant delete on table "public"."v_person_operational_status" to postgres;
grant insert on table "public"."v_person_operational_status" to postgres;
grant maintain on table "public"."v_person_operational_status" to postgres;
grant references on table "public"."v_person_operational_status" to postgres;
grant select on table "public"."v_person_operational_status" to postgres;
grant trigger on table "public"."v_person_operational_status" to postgres;
grant truncate on table "public"."v_person_operational_status" to postgres;
grant update on table "public"."v_person_operational_status" to postgres;
grant delete on table "public"."v_person_operational_status" to service_role;
grant insert on table "public"."v_person_operational_status" to service_role;
grant maintain on table "public"."v_person_operational_status" to service_role;
grant references on table "public"."v_person_operational_status" to service_role;
grant select on table "public"."v_person_operational_status" to service_role;
grant trigger on table "public"."v_person_operational_status" to service_role;
grant truncate on table "public"."v_person_operational_status" to service_role;
grant update on table "public"."v_person_operational_status" to service_role;
revoke all on table "public"."v_admin_cadastros" from public, anon, authenticated, service_role;
grant delete on table "public"."v_admin_cadastros" to postgres;
grant insert on table "public"."v_admin_cadastros" to postgres;
grant maintain on table "public"."v_admin_cadastros" to postgres;
grant references on table "public"."v_admin_cadastros" to postgres;
grant select on table "public"."v_admin_cadastros" to postgres;
grant trigger on table "public"."v_admin_cadastros" to postgres;
grant truncate on table "public"."v_admin_cadastros" to postgres;
grant update on table "public"."v_admin_cadastros" to postgres;
grant delete on table "public"."v_admin_cadastros" to service_role;
grant insert on table "public"."v_admin_cadastros" to service_role;
grant maintain on table "public"."v_admin_cadastros" to service_role;
grant references on table "public"."v_admin_cadastros" to service_role;
grant select on table "public"."v_admin_cadastros" to service_role;
grant trigger on table "public"."v_admin_cadastros" to service_role;
grant truncate on table "public"."v_admin_cadastros" to service_role;
grant update on table "public"."v_admin_cadastros" to service_role;

revoke all on function "public"."calendar_events_between"(p_start timestamp with time zone, p_end timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function "public"."calendar_events_between"(p_start timestamp with time zone, p_end timestamp with time zone) to postgres;
grant execute on function "public"."calendar_events_between"(p_start timestamp with time zone, p_end timestamp with time zone) to service_role;
revoke all on function "public"."f_norm"(t text) from public, anon, authenticated, service_role;
grant execute on function "public"."f_norm"(t text) to anon;
grant execute on function "public"."f_norm"(t text) to authenticated;
grant execute on function "public"."f_norm"(t text) to postgres;
grant execute on function "public"."f_norm"(t text) to public;
grant execute on function "public"."f_norm"(t text) to service_role;
revoke all on function "public"."set_updated_at"() from public, anon, authenticated, service_role;
grant execute on function "public"."set_updated_at"() to anon;
grant execute on function "public"."set_updated_at"() to authenticated;
grant execute on function "public"."set_updated_at"() to postgres;
grant execute on function "public"."set_updated_at"() to public;
grant execute on function "public"."set_updated_at"() to service_role;
revoke all on function "public"."submit_anamnese"(payload jsonb) from public, anon, authenticated, service_role;
grant execute on function "public"."submit_anamnese"(payload jsonb) to postgres;
grant execute on function "public"."submit_anamnese"(payload jsonb) to service_role;
revoke all on function "public"."submit_cadastro"(payload jsonb) from public, anon, authenticated, service_role;
grant execute on function "public"."submit_cadastro"(payload jsonb) to postgres;
grant execute on function "public"."submit_cadastro"(payload jsonb) to service_role;
revoke all on function "public"."sync_people_location"() from public, anon, authenticated, service_role;
grant execute on function "public"."sync_people_location"() to anon;
grant execute on function "public"."sync_people_location"() to authenticated;
grant execute on function "public"."sync_people_location"() to postgres;
grant execute on function "public"."sync_people_location"() to public;
grant execute on function "public"."sync_people_location"() to service_role;
revoke all on function "public"."uuid_generate_v7"() from public, anon, authenticated, service_role;
grant execute on function "public"."uuid_generate_v7"() to anon;
grant execute on function "public"."uuid_generate_v7"() to authenticated;
grant execute on function "public"."uuid_generate_v7"() to postgres;
grant execute on function "public"."uuid_generate_v7"() to public;
grant execute on function "public"."uuid_generate_v7"() to service_role;
