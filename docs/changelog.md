## 2026-05-27 — CRM Flag Haus: anamnese, consentimentos e motivações (Leva 0007)

### Adicionado

- ENUM `consent_type` com 4 valores: `procedure`, `lgpd`, `image`, `marketing`
- Tabela `clinical_records` — anamnese por job, wide table com campos clínicos
- Tabela `consents` — registro append-only de consentimentos, todos os tipos
- Tabela `motivations` — histórico append-only de motivações declaradas pelo
  cliente
- Todas as 3 tabelas com RLS habilitada (policies pendentes — ver decision log
  da Leva 0006)

### Aprovado e documentado

- Copy v2 dos questionários `/anamnese` e `/cadastro` (Versão A + B
  consolidadas)
- Arquivo de referência: `docs/copy_anamnese_v2_consolidado.md`
- Tom alinhado ao Brand Book Flag Haus (seção 4 — Tom de Voz)
- Lógica de "telefone como chave + pula o que já tem" definida

### Pendente

- Implementação dos forms `/anamnese` e `/cadastro` (Bloco 3 do plano de junho)
- Página de admin do Julio (Bloco 4)
- Promoção de chaves de `extra_data` para colunas dedicadas (quando houver massa
  crítica e padrão claro)

---

## 2026-05-27 — CRM Flag Haus: schema base (Leva 1 + 2)

### Adicionado

- Extensão PostGIS habilitada
- Função `public.uuid_generate_v7()` (substitui extensão `pg_uuidv7`
  indisponível no Supabase hosted)
- Função `public.set_updated_at()` (trigger genérico reusável)
- ENUMs: `lifecycle_stage`, `job_status`, `user_role`
- Tabela `people` — entidade central, identidade frouxa
- Tabela `jobs` — orçamentos/trabalhos/cancelamentos
- Tabela `lifecycle_transitions` — histórico append-only de mudanças de stage
- Tabela `identity_links` — resolução anonymous_id ↔ person_id
- Tabela `events` — timeline unificada (funil + marketing)
- Tabela `user_roles` — mapeamento auth.users → role
- Tabela `customer_segments_snapshot` — foto mensal da carteira
- Trigger `people_sync_location` — sincroniza geography a partir de lat/lng
- 7 tabelas com RLS habilitada (policies pendentes — ver decision log)

### Pendente

- RLS policies (Leva 3, adiada conscientemente)
- Custom Access Token Hook (Leva 3)
- pg_cron + snapshot mensal (junho, junto com Bloco 7)

---

## v0.1.0 — 2026-01-26

### Stack Reset e Fundação Técnica do Projeto Flag Haus

- Limpeza deliberada da implementação anterior baseada em Gutenberg + Astra.
- Extração integral do conteúdo textual da Home para documentação estruturada.
- Definição formal do Elementor como engine de layout principal.
- Adoção do tema Hello Elementor como base neutra e não opinativa.
- Instalação dos plugins essenciais (SEO, segurança, embeds), sem configuração
  prematura de performance.
- Preparação do ambiente para reconstrução incremental com foco em motion,
  escalabilidade e sanidade técnica.

**Impacto:**

- Eliminação de dívida estrutural precoce.
- Base estável para construção do layout e animações futuras.
- Separação clara entre conteúdo, layout e motion desde o início.

**Responsável:** Gattiboni

---

## 2026-06-17 — Setup inicial Next.js + Supabase + Vercel (Spec #2)

### Adicionado

- Projeto Next.js 16.2.9 inicializado na raiz do repo (TypeScript, App Router,
  Tailwind, src/, ESLint, sem Turbopack)
- Dependências: `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `@types/node`
- Estrutura de pastas:
  - `src/app/(cadastro)/page.tsx` — placeholder da renovação de cadastro
  - `src/app/antes-da-sessao/page.tsx` — placeholder da anamnese pré-sessão
  - `src/app/%5F%5Fhealth/page.tsx` — health check técnico (URL pública
    `/__health`)
  - `src/lib/supabase/client.ts` — cliente browser
  - `src/lib/supabase/server.ts` — cliente server (Server Components/Actions)
  - `src/lib/supabase/types.ts` — placeholder
  - `src/components/.gitkeep`
- Design system base: CSS variables (paleta Flag Haus), fontes Fraunces + Lato
  via `next/font`, `globals.css` com `@layer base`
- Env vars: `.env.local` (gitignored) + `.env.example` (commitável)
- `readme.md` raiz substituído — reflete Next.js + Vercel + Supabase como stack
  canônica

### Validado

- α (textual): arquivos no lugar, `docs/` intacto, env vars corretas,
  `.gitignore` cobre `.env.local`
- β (executável): 8/8 verdes
  - `npm install` sem erro (2 vulns moderadas transitivas — não bloqueante,
    anotado pra revisar)
  - `npm run dev` sobe em `:3000`
  - `/` HTTP 200 com "Oi." em Fraunces
  - `/antes-da-sessao` HTTP 200 com título correto
  - `/__health` HTTP 200 com `Status: ok` e `People count: 0`
  - Fontes self-hosted via `next/font` (não fallback)
  - Paleta correta no CSS compilado
  - `npm run build` exit 0

### Pendente

- Deploy Vercel + configuração DNS Hostinger (CNAME `cadastro` → Vercel)
- Confirmação de `cadastro.flaghaus.art/__health` em produção
- RLS policy mínima de SELECT em `people` (necessária pra Spec #3, ainda não
  criada)
- Implementação real dos formulários (Spec #3)
- Revisão de `npm audit` após Spec #3

---

## 2026-06-17 — RLS: deny explícito para anon e authenticated (migration 0007)

### Adicionado

- Migration `explicit_deny_anon_authenticated` aplicada no Supabase
  (`inuboxnkbtkvtxbupmqb`)
- 40 policies criadas (4 por tabela × 10 tabelas):
  - `deny_anon_select` — deny SELECT pra role `anon`
  - `deny_anon_write` — deny ALL (insert/update/delete) pra role `anon`
  - `deny_authenticated_select` — deny SELECT pra role `authenticated`
  - `deny_authenticated_write` — deny ALL pra role `authenticated`
- Tabelas cobertas: `people`, `jobs`, `lifecycle_transitions`, `identity_links`,
  `events`, `user_roles`, `customer_segments_snapshot`, `clinical_records`,
  `consents`, `motivations`

### Comportamento

- **Não mudou** — RLS habilitada sem policies já era deny-all implícito.
- **Mudou** — intenção agora é explícita, advisors silenciados, protegido contra
  "consertos" futuros equivocados.
- `service_role` continua com acesso total (bypass nativo Supabase, não precisa
  de policy).
- `/__health` em produção continua respondendo `Status: ok` / `People count: 0`.

### Pendente

- Substituir policies de `authenticated` por regras reais quando admin do Julio
  existir (Bloco 4)
- Auth Hook com `app_role` no JWT (Leva 3 do schema, ainda adiada)
- Spec #3a: Server Actions com service_role pra leitura/escrita server-side

---

## 2026-06-17 — CRM: leitura privilegiada via Server Action findPersonByPhone (Spec #3a)

### Adicionado

- `src/lib/supabase/admin.ts` — cliente Supabase com service_role, protegido por
  `import 'server-only'`
- `src/lib/utils/phone.ts` — `normalizePhone()` e `isValidBrazilianPhone()`,
  funções puras
- `src/app/actions/people.ts` — Server Action `findPersonByPhone(rawPhone)` com
  discriminated union `FindPersonResult` (found / not_found / invalid_phone /
  error)
- `src/app/%5F%5Fhealth/HealthClient.tsx` — Client Component com input + botão
  pra testar busca por telefone
- Validação Zod no input + normalização BR + filtro `deleted_at IS NULL`
- Logs server-side com prefixo `[findPersonByPhone]`

### Modificado

- `src/app/%5F%5Fhealth/page.tsx` — migrado de cliente público pra
  `createAdminClient`. Coerência com decisão #020.
- `.env.example` — adicionado `SUPABASE_SERVICE_ROLE_KEY=`

### Validado

- α (textual): arquivos no lugar, `docs/` intocado, env vars corretas
- β (executável): 11/11 verdes
  - Local: build limpo (`server-only` honrado), 3 cenários de busca respondem
    JSON correto
  - Produção: deploy Vercel verde, 3 cenários respondem em
    `cadastro.flaghaus.art/__health`, log `[__health] supabase ok` visível no
    build da Vercel — service_role confirmada em produção

### Pendente

- Spec #3b: form `/` (renovação retroativa) completo, usando
  `findPersonByPhone` + Server Actions de upsert
- Spec #3c: form `/antes-da-sessao` (anamnese) completo
- Migrar `/__health` pra rota dinâmica (ou remover) quando houver dado real no
  banco — hoje está prerenderizada como estática durante build

---

## 2026-07-05 — CRM: form /cadastro completo — wizard 18 steps + E.164 (Spec #3b)

### Adicionado

- `src/app/(cadastro)/CadastroForm.tsx` — orquestrador client do wizard (18
  steps, estado único via `useState`, submit imperativo com `useTransition`)
- `src/app/(cadastro)/page.tsx` — Server Component passa
  `getPersonProfileByPhone` e `submitCadastro` como props (padrão #3a)
- `src/components/form/StepShell.tsx` — moldura do step (header, contador
  renumerado por steps visíveis, nav)
- `src/components/form/OptionPills.tsx` — grupo de opções estilo pill,
  controlado
- `src/components/form/ConfirmField.tsx` — confirmação leve com edição inline
  (confirmar/corrigir sem tela extra)
- `src/components/form/GeoFields.tsx` — bairro/cidade sempre editáveis + botão
  de geolocalização
- `src/components/form/PhoneField.tsx` — seletor de país (BR default/primeiro) +
  input de telefone com validação por país
- `src/lib/utils/geo.ts` — `reverseGeocode()` client-side via BigDataCloud (sem
  API key); bairro extraído de `administrative.adminLevel >= 9`, city de
  `adminLevel === 8`, guard bairro ≠ cidade
- Server Actions em `src/app/actions/people.ts` (mesmo arquivo, padrão #3a
  preservado):
  - `getPersonProfileByPhone(rawPhone, country='BR')` — perfil completo +
    `extra_data` + estado dos consentimentos (lgpd vigente? opt-in atual?),
    decide o que pular/confirmar/perguntar
  - `submitCadastro(payload)` — valida com Zod, monta payload, chama a RPC
    transacional

### Modificado

- `src/lib/utils/phone.ts` — substituído:
  `normalizePhone`/`isValidBrazilianPhone` removidos; agora
  `toE164(input, country)` via `libphonenumber-js/max`. Todos os call sites
  atualizados
- `findPersonByPhone` — ganhou parâmetro `country='BR'`, usa E.164
  (retrocompatível com chamada de 1 argumento em `/__health`)

### Banco (via MCP — migrations e seeds)

- Migration `rpc_submit_cadastro` — função transacional
  `submit_cadastro(payload jsonb)`: upsert `people` (null preserva, `extra_data`
  merge) + insert `consents` + insert `motivations` (se houver) + insert
  `events`, tudo-ou-nada. Execução restrita a `service_role`
- Migration `rpc_submit_cadastro_e164` — regex do phone de `^\d{10,11}$` para
  `^\+[1-9]\d{7,14}$` (formato canônico E.164)
- Seeds de teste: `+5511900000001` (perfil completo, returning com pulos
  máximos) e `+5511900000003` (perfil parcial, testa regra por-campo). Marcados
  `extra_data.seed = true`

### Dependência nova

- `libphonenumber-js@^1.13.8` — primeira dependência de terceiro do projeto.
  Import via subpath `/max` (metadata completa com padrões nacionais; a `min`
  valida só comprimento)

### Decisões de mecânica

- Telefone canônico E.164 internacional (base do Julio inclui clientes de fora
  do BR)
- Submit único no final via RPC transacional (1 leitura no telefone + 1 escrita
  no fechamento; zero insert direto do client)
- Regra de pulo é por campo, não por modo: returning com campo vazio pergunta
  normalmente
- LGPD do `/cadastro` usa versão curta (sem a frase de saúde — o form não coleta
  saúde; a frase pertence ao `/antes-da-sessao`)
- Geolocalização é progressive enhancement: campos manuais sempre visíveis;
  lat/lng invisível; falha/negação segue para digitação manual

### Validado

- α: arquivos no lugar, `findPersonByPhone` intacta, escrita só via RPC, `docs/`
  intocado
- β (local): build limpo; fluxo novo completo grava nas 4 tabelas em E.164;
  returning completo (`...001`) renumera para 13 steps e conclui; returning
  parcial (`...003`) pergunta tudo incl. LGPD; validações de telefone por país
  (`1198334157` rejeitado, `11983340447` → `+5511983340447`, US →
  `+12025550123`); geo com bairro ≠ cidade (Vila Mariana ok, centro SP → bairro
  vazio + city São Paulo); offline/retry preserva respostas
- Banco (via MCP): submits confirmados nas 4 tabelas, formato 100% E.164, seeds
  preservados, registros de teste limpos

### Pendente

- Spec #3c: form `/antes-da-sessao` (anamnese) — nasce com
  PhoneField/GeoFields/pipeline prontos
- Refinamento visual (branding book + wireframe pra aprovação) — combinado para
  a 3c
- Bandeiras SVG no PhoneField (emoji não renderiza no Windows/Chrome — mostra
  "BR")
- Remover `console.debug` do geo.ts na 3c
- Endurecer validação BR para exigir celular de 11 dígitos? (aberto — a lib
  aceita fixo de 10 dígitos como válido)
- Migrar `/__health` para dinâmica ou remover antes do lançamento

---

## 2026-07-13 — CRM: gate de idade + cadeia de geocoding + autocomplete (Spec #3b-fix)

### Adicionado

- `src/lib/utils/age.ts` — funções puras `calculateAge()` (anos completos,
  `today` injetável, `null` em data inexistente) e `isEligibleAge()` (data real,
  não-futura, ≤ 120 anos, ≥ 18 anos). Sem biblioteca de data nova — `Date`
  nativo
- `src/lib/utils/geo.ts` — arquitetura de adaptadores plugáveis:
  - Tipos `GeoResult` e `GeoProvider` exportados
  - Provider `nominatim` (**primário**) —
    `suburb ?? neighbourhood ??
    city_district` para bairro;
    `city ?? town ?? municipality` para cidade
  - Provider `bigdatacloud` (**fallback**) — lógica anterior preservada na
    íntegra (`adminLevel >= 9` / `=== 8`)
  - `reverseGeocode()` orquestra em ordem, aplica o guard `bairro ≠ cidade` em
    cada resultado, retorna o primeiro com bairro; senão o primeiro com cidade;
    senão `{null, null}`. Erro/timeout de um provider vira `console.warn` e
    passa ao próximo — nunca propaga. Timeout de 5s por provider via
    `AbortController`
- `src/lib/utils/geo.ts` — `searchPlaces(query, kind, bias?, signal?)` +
  `PlaceSuggestion`: autocomplete via **Photon** (`photon.komoot.io`, dados OSM,
  sem API key). Filtro client-side por `osm_value` (whitelist separada para
  bairro e cidade), dedupe por `(name + state + country)`, cap de 5 sugestões,
  viés geográfico (lat/lng do geo, ou São Paulo por padrão), timeout 4s, falha →
  array vazio
- `src/components/form/GeoFields.tsx` — subcomponente `AutocompleteInput`
  reutilizado nos dois campos: debounce de 300ms a partir de 3 caracteres,
  `AbortController` por tecla, dropdown na paleta Flag Haus, navegação por
  teclado (↑ ↓ Enter Esc), clique-fora fecha, indicador de carregamento, zero
  resultados não abre dropdown. Digitação livre sempre permitida — autocomplete
  nunca é gate
- `src/app/(cadastro)/CadastroForm.tsx` — step de **gate de idade** (data de
  nascimento obrigatória) posicionado logo após o telefone e o reconhecimento;
  tela de bloqueio terminal para menores de 18 (sem avançar, sem voltar, sem
  escrita)
- Tecla **Enter avança o step**, reutilizando os mesmos handlers do botão
  (`handleNext`, `handlePhoneNext`, `handleGateNext`, `handleLocationNext`) —
  zero duplicação de validação. Ignorado em `<textarea>`. Não avança quando o
  dropdown do autocomplete está aberto (coordenação via `e.defaultPrevented`)

### Modificado

- `src/app/(cadastro)/CadastroForm.tsx`:
  - O step de data de nascimento (antes opcional, posicionado adiante no wizard)
    **migrou** para logo após o reconhecimento. Não duplicou — o antigo foi
    removido, junto de `formatDateBR` e `isFilled(6)`, que só serviam a ele
  - Campo cidade nasce **vazio** (antes tinha default `'São Paulo'` no state)
  - Hidratação do returning: `city: p.extra.city ?? ''` (antes injetava
    `'São Paulo'`)
  - `isFilled(7)` passa a exigir bairro **e** cidade para usar o atalho de
    confirmação
  - `buildPayload` envia `extra.city` incondicionalmente
  - Estado ganha `birthError`, `cityError`, `blocked`; `submitLockRef`
    (síncrono) protege contra submit duplo
- `src/components/form/GeoFields.tsx` — placeholder do bairro deixa de ser
  `"Vila Mariana"` (um bairro real, que parecia campo preenchido) e passa a ser
  `"Seu bairro"`; campo cidade ganha placeholder `"Sua cidade"` e atributo
  `required`
- `src/app/actions/people.ts`:
  - `birth_date` deixa de ser `.nullable()` no `cadastroPayloadSchema` e ganha
    `.refine(isEligibleAge)` — obrigatório, com gate de idade ≥ 18 validado
    **server-side**
  - `extra_data` ganha `.refine()` exigindo `city` não-vazia. `neighborhood`
    permanece opcional
- `src/lib/utils/geo.ts` — removidos todos os `console.debug` (pendência herdada
  da #3b)

### Banco

- Nenhuma migration. `birth_date` permanece **nullable** no schema (obrigatório
  apenas na aplicação — ver decision #023)
- Seeds de teste adicionados: `+5511900000004` (sem `birth_date`, exercita o
  gate) e `+5511900000005` (16 anos, exercita o bloqueio). Marcados
  `extra_data.seed = true`
- Correção de dado: `extra_data.neighborhood` do seed `+5511900000003` estava
  gravado como `"São Paulo"` — efeito do default de cidade que impedia o
  geocoding de escrever. Removido

### Bugs corrigidos

- **Geolocalização nunca preencheu cidade.** O campo nascia com default
  `'São Paulo'` no state, e `GeoFields` só gravava a cidade do `reverseGeocode`
  quando `!city.trim()`. Como `city` nunca estava vazio, o retorno do geocoder
  era descartado silenciosamente. O "São Paulo" visível na tela era o default,
  não o resultado da geolocalização
- **Bairro não era resolvido em boa parte de São Paulo.** A BigDataCloud não
  devolve `adminLevel >= 9` para República, Sé/Centro nem Copacabana — só para
  bairros que também são subprefeituras (Vila Mariana, Pinheiros). O código
  estava correto; a fonte é que era incompleta
- **`cityError` era invisível.** O `<GeoFields>` tem dois locais de
  renderização. A prop `cityError` chegava apenas no ramo `isFilled(7)` —
  justamente aquele em que a validação nunca dispara. O ramo do formulário
  completo, onde a validação sempre roda, recebia `undefined`, e
  `{cityError && <p>…}` era sempre falso. O avanço era barrado sem nenhuma
  mensagem na tela

### Validado

- α (textual): `reverseGeocode` e providers existentes intactos; escrita segue
  só via RPC; nenhuma migration; nenhuma dependência nova; `docs/` intocado
- β (executável): 6/6 verdes
  - Returning completo (`...001`) — gate pulado, submit conclui, `birth_date`
    intacto, `updated_at` avança, eventos incrementam
  - Returning sem `birth_date` (`...004`) — gate aparece, data capturada e
    gravada
  - Returning menor (`...005`) — bloqueio dispara logo após o telefone;
    `updated_at = created_at`, **0 eventos, 0 consentimentos** (nada gravado)
  - **Cadastro novo do zero** (`+5511983340484`) — registro criado, bairro
    `"República"`, cidade `"São Paulo"`, 1 evento
  - Cidade vazia — não avança **e o erro aparece na tela**
  - Enter avança em campo de texto; quebra linha em `<textarea>`; seleciona
    sugestão (sem avançar) com o dropdown aberto
  - Autocomplete: `"rep"` → `"República — São Paulo"`; seleção de bairro
    preenche a cidade quando vazia
  - Geo negado — campos vazios com placeholder, sem `"São Paulo"` fantasma
- Nota de teste: geolocalização em desktop tem precisão de ±2000m (Wi-Fi/IP, não
  GPS). Coordenadas da República resolveram para Glicério — o provider está
  correto; a coordenada é que está torta. Validação com GPS real depende de
  teste em celular, em produção

### Pendente

- Teste de geolocalização em celular (GPS real) em `cadastro.flaghaus.art`
- Limpar registros de teste do banco (`+5511983340484`) — seeds `...001`,
  `...003`, `...004`, `...005` devem ser mantidos
- Spec #3c: form `/antes-da-sessao` (anamnese) — nasce com `PhoneField`,
  `GeoFields` (agora com autocomplete), gate de idade e pipeline E.164 prontos
- Refinamento visual (branding book + wireframe para aprovação) — combinado para
  a 3c
- Bandeiras SVG no `PhoneField` (emoji não renderiza no Windows/Chrome)
- Endurecer validação BR para exigir celular de 11 dígitos? (aberto)
- Migrar `/__health` para rota dinâmica ou remover antes do lançamento
- `npm audit` — 2 vulns moderadas transitivas, revisar
- Nominatim e Photon são serviços comunitários sem SLA. Em caso de bloqueio por
  volume, o caminho é proxiar via Server Action (permite `User-Agent` próprio) —
  não é necessário no volume atual

---

## 2026-07-13 — MOAS: inventário e snapshot do banco (autodescoberta)

### Adicionado

- `scripts/moas.mjs` — script Node que se conecta ao Postgres do Supabase,
  descobre o schema por autodescoberta (zero hardcoding de nomes de tabela,
  coluna, função ou tipo) e emite dois artefatos versionados
- `docs/db/schema.md` — inventário legível do schema `public`: extensões, enums,
  tabelas com colunas/constraints/índices/triggers/policies/grants, funções com
  corpo completo, migrations registradas
- `docs/db/schema.sql` — DDL executável, ordenado por dependência, para recriar
  o schema `public` num projeto Supabase novo
- `.githooks/pre-push` — bloqueia o push quando o schema do banco diverge do
  snapshot commitado. Não commita sozinho: avisa e barra
- `.gitattributes` — fixa `eol=lf` nos dois snapshots. Sem isso, o
  `core.autocrlf` do Windows reescreveria os arquivos no checkout e o hook
  divergiria em todo push, virando alarme falso
- `certs/prod-ca-2021.crt` — CA do Supabase (público), usada para verificação
  TLS completa (cadeia + hostname)
- `npm run moas` e `npm run moas:check`
- `pg@^8.22.0` em `devDependencies` — única dependência nova

### Corrigido

- `submission_id` em `jobs.extra_data` ganhou índice único parcial
  (`jobs_submission_id_unique`), impedindo job duplicado por reenvio do
  formulário. Aplicado no banco e registrado em `schema_migrations`

### Validado

- β 13/13 verdes pelo comando real (sem wrapper): determinismo por hash em runs
  consecutivos, `moas:check` exit 0/1 correto, CA ausente = erro fatal sem
  fallback, zero vazamento de credencial nos snapshots, `submit_cadastro` com
  corpo completo, 40 policies, 10 tabelas, PostGIS filtrado, `npm run build`
  passando

### Pendente

- **Teste 14 — replay do `schema.sql` contra um banco vazio: NÃO EXECUTADO.**
  Dispensado por decisão do Alan (custo/benefício não fecha num projeto sem
  massa de dado). O `schema.sql` é **presumido, não verificado** — o próprio
  arquivo declara isso no cabeçalho. Enquanto não for executado, o gerador de
  DDL não tem prova de correção.

---

## 2026-07-13 — CRM: form /antes-da-sessao (anamnese) — wizard 31 steps (Spec #3c)

- Wizard de 31 steps + tela de bloqueio de menor: gate de idade, anamnese de
  saúde (região do corpo, alergias, medicação, diabetes, pele, gravidez com 5
  opções, saúde geral, últimas 24h), consentimentos e cadastro com "pula o que
  já tem" por campo.
- Rota via route group: `src/app/(anamnese)/antes-da-sessao/page.tsx`;
  placeholder antigo removido.
- Server Action `submitAnamnese` (Zod + `service_role`) e leitura de perfil
  `getAnamneseProfileByPhone` — estado de consents append-only lido sempre pela
  linha mais recente.
- RPC transacional `submit_anamnese` (escrita atômica em `people`, `jobs`,
  `clinical_records`, `consents`, `motivations`, `events`) — testada 9/9 antes
  do front, com idempotência por `submission_id` e índice único parcial.
- Consentimento de dados de saúde como step destacado
  (`consent_type = 'health'`, LGPD Art. 11, I); `policy_version` obrigatório em
  todo consent; textos congelados em `docs/legal/consentimento_anamnese_v1.md`;
  constante única `POLICY_VERSION_ANAMNESE` em `src/lib/legal/policy.ts`.
- Copy v3 substitui o v2 (renomeado `_VENCIDO`); job nasce vazio (status default
  `quoted`, preços/timestamps null).
- Componentes 100% herdados do `/cadastro` sem fork; zero dependência nova;
  `/cadastro` intocado.
- β §14: 1–14 verdes (agente de navegador + verificação SQL; 5 execuções
  acidentais serviram de stress test do skip). Teste 7 visual aceito por
  camadas. **Pendente não-impeditivo:** testes 15/17 (Enter/autocomplete +
  celular real em produção).
- Docs: decisão #025, plano consolidado v4.

**Impacto:**

- Bloco 3 funcionalmente completo — os dois formulários públicos no ar
  escrevendo no Supabase.
- Caminho crítico passa ao Bloco 4 (admin): pré-condição definida para envolver
  o Julio (admin navegável em produção).

**Responsável:** Gattiboni (validação) · Claudinho (spec/arquitetura) · Codinho
(implementação)

---

## 2026-07-15 — CRM: emenda visual do `<PersonEdit>` — lápis/cadeado condicional

### Alterado

- `src/components/admin/PersonEdit.tsx` refatorado do modelo "12 inputs
  abertos + 12 cadeados livres" para modelo **leitura por padrão**:
  - Cada campo editável renderiza `LABEL / valor formatado / ✎`
  - Clique no ✎ vira aquele campo em modo edição inline com Salvar/Cancelar;
    outras linhas permanecem em leitura
  - 🔒 (oxblood) substitui o ✎ **apenas** em campos com entrada em
    `people.extra_data.admin_locks`
  - Clique no 🔒 abre menu dropdown (`role="menu"`, fecha em Esc e clique fora)
    com "Editar" e "Destravar"
- Formatação em modo leitura: `formatDateBR` para data, `formatPhoneBR` para
  telefone, rótulo do select (não o valor cru), `"—"` em `--granite` para vazio
- Botão global "Salvar" no rodapé removido — Salvar/Cancelar vivem na linha em
  edição
- Um editor por vez: abrir ✎ em outro campo fecha o anterior e descarta o
  rascunho
- Salvar sem mudança não chama o servidor (evita lock espúrio + evita disparar
  `confirm()` do telefone à toa)
- `<label>` virou `<div>` + `<span>`; inputs em edição ganharam `aria-label`
  para preservar nome acessível

### Não alterado

- Server Actions `updatePerson` e `unlockField` — comportamento e assinatura
  idênticos
- Server Action `submit_cadastro`/`submit_anamnese` (Emenda C, respeita
  `admin_locks`)
- Aviso do "fantasma do upsert" ao editar telefone — mantido, agora dispara
  dentro do fluxo do ✎

### Validado

- Build limpo: `tsc --noEmit`, `eslint`, `next build` — todos sem erro
- β manual (6/6 verdes) — Marina em `/admin/people/{id}`:
  1. Todos os campos editáveis mostram ✎, nenhum 🔒 (Marina não tem
     `admin_locks`)
  2. Clicar ✎ do email → linha vira input + Salvar/Cancelar, outras linhas
     permanecem em leitura
  3. Salvar novo email → volta pra leitura, linha agora mostra 🔒 no lugar do ✎
  4. Clicar 🔒 → menu com "Editar" e "Destravar" aparece corretamente
  5. Clicar "Destravar" → `confirm()` dispara, aceita → linha volta a mostrar ✎
  6. Menu do 🔒 fecha em Esc e clique fora — comportamento correto

### Dívida técnica rastreada

- Ao salvar telefone digitado como "11 99999-8888", a linha exibe essa forma até
  o próximo carregamento, quando `revalidatePath` traz o E.164 do servidor.
  Corrigir exigiria sincronizar estado com props ou mexer no retorno da Server
  Action — proibido pela emenda. Aceito como dívida cosmética
- Bloco 4 admin permanece em desenvolvimento; falta apenas #4d (job manual) para
  fechar o bloco funcional; refatoração visual completa via design system entra
  como spec seguinte

**Impacto:**

- Modelo de interação lápis/cadeado aprovado e em produção — modelo apropriado
  para escala de `admin_locks` (raro em condição real; frequente = ruído)
- Bloco 4 caminho crítico: #4d (job manual) + Spec #4c-visual (integração design
  system)

**Responsável:** Gattiboni (validação) · Claudinho (spec/arquitetura) · Codinho
(implementação)

---

## 2026-07-15 — CRM: Adoção do Design System Flag Haus (Spec #4c-visual)

### Adicionado

- **Tokens CSS (5 camadas)** em `src/styles/tokens/`: colors, typography,
  spacing, surfaces, semantic. Consumidos por `src/app/globals.css` via
  `@import` direto (Turbopack não iça `@import` aninhado).
  `src/styles/styles.css` mantido como entry point portátil.
- **Fontes** via `next/font/google` no `layout.tsx`: Inter (headings,
  `-0.01em`), Lato (corpo), Bebas Neue (letreiro "FLAG HAUS").
- **10 componentes UI** em `src/components/ui/`: Button, Input, Select,
  Textarea, Checkbox, RadioGroup, Card + CardHeader, Badge, Alert, Dialog.
  Barrel `index.ts` re-exporta os 10 com tipos; componentes client (`Input`,
  `Select`, `Textarea`, `Checkbox`, `RadioGroup`, `Dialog`) e server (`Card`,
  `CardHeader`, `Badge`, `Alert`, `Button`) coexistem no mesmo barrel — a
  fronteira só se cria onde o componente é usado.
- **Escala de espaçamento** exposta ao Tailwind com prefixo `fh-` via `@theme`
  em `globals.css`: `p-fh-5`, `border-fh-subtle`, `rounded-fh-md`. Não inventa
  valor — apelida token. Prefixo evita colisão com a escala default do Tailwind.
- **Dep nova:** `lucide-react` (versão pinada) — ícones consistentes com a
  fineline da marca (stroke 1.5px).
- **Assets:** `public/brand/` com 3 PNGs oficiais do FH monogram
  (onyx-on-whisper, white-on-onyx, wordmark-lockup-dark).
- **Docs:** `docs/design-system/` com README adaptado + SKILL.md + `adoption.md`
  (regra em vigor).

### Alterado (refactor visual completo)

- **Form público:** `/` (cadastro) e `/antes-da-sessao` (anamnese wizard 31
  steps) consumindo componentes UI. `OptionPills` reescrito internamente como
  `RadioGroup` (API preservada, ~20 chamadas nos wizards intocadas).
- **Admin:** `/admin` (fila), `/admin/jobs/[id]`, `/admin/people/[id]`,
  `/admin/buscar`, `/admin/login`. Wrapper raiz com `data-density="compact"`.
- **`<PersonEdit>`:** ícones ✎/🔒 via `lucide-react`, botões e inputs via
  componentes UI, dropdown do 🔒 estilizado com tokens, `confirm()` do destravar
  substituído por `<Dialog variant="danger">` com foco automático no botão de
  confirmar, fechamento em Esc, devolução de foco ao cadeado. `confirm()` nativo
  do telefone permanece — substituição exigiria reestruturar o fluxo síncrono
  (dívida rastreada).
- **Hierarquia de alerta clínico na anamnese:** alergia é o único
  `<Alert variant="critical">` (Oxblood pleno, `role="alert"`, ícone
  `AlertTriangle`). Medicação, diabetes, pele, gravidez viram `warning`
  (Terracota). Consent de saúde do step 15 recebeu modificador novo
  `.fh-card--accent` (borda oxblood 1.5px) — não usa `critical` pra não gastar o
  orçamento 10/90 duas vezes.
- **Badge de status do job:** usa nomes do enum (`quoted`, `confirmed`,
  `no_response`, `executed`, `cancelled`), com rótulos UX ("A orçar",
  "Confirmado" etc). Aparece no detalhe do job e na lista de jobs da pessoa; não
  na fila (lá o status é editável e os grupos já separam).
- **`/__health`:** refatorado pra consumir tokens novos (usava vars
  `--onyx`/`--paper` que sumiram; dívida rastreada anterior).
- **ESLint:** `_reference/**` adicionado aos ignores.

### Não alterado

- Server Actions (todas), RPCs, schema — intocados.
- Modelo lápis/cadeado do `<PersonEdit>` (decisão #026) — comportamento
  idêntico, apenas visual atualizado.
- Regras da Emenda C (RPCs respeitam `admin_locks`) — intocadas.
- Route groups, middleware/proxy, wizard state, validação Zod, gate de idade —
  intocados.

### Validado

- α: `tsc --noEmit`, `next build`, `eslint` (2 erros pré-existentes em
  `CadastroForm.tsx:157-158`, não introduzidos por esta spec), grep de hex
  hardcoded / box-shadow / gradient / blur em `src/` — zero regressões, zero
  violações da regra de adoção.
- `npm run moas:check` passa — banco intocado, `docs/db/` limpo.
- β manual (Alan no navegador, 13 passos da §5.3 da spec + varredura estética):
  - Form público: wizard completo funciona, radio group substituindo pill valida
    sem regressão de UX
  - Admin: densidade compact visivelmente mais apertada que o form público
  - Job da Marina: alerta crítico de alergia impossível de ignorar (Oxblood
    pleno)
  - `<PersonEdit>`: lápis vira input inline ao clicar, salvar volta pra
    leitura + cadeado aparece, menu do cadeado com Editar/Destravar, Dialog
    custom no destravar (foco automático, Esc fecha, foco volta ao cadeado)
  - Focus outline sólido 2px onyx em toda tela ao Tab — nunca brilho
- Testes secundários pelo Comet: complementaram varredura sistemática (rodada 14
  do roteiro pedia login bloqueado propositalmente pra testar
  `<Alert critical>`).

### Dívidas rastreadas (não bloqueantes)

- `window.confirm` do telefone no `<PersonEdit>` permanece nativo — substituição
  exigiria reestruturar fluxo síncrono do `handleSave`
- Logo em SVG vetorial (Julio ainda não mandou)
- 2 erros de ESLint pré-existentes em `CadastroForm.tsx:157-158`
  (react-hooks/refs, mutação de ref no render)
- Neue Einstellung: se comprada no futuro, swap trivial em
  `tokens/typography.css` + `layout.tsx`

**Impacto:**

- Bloco 4 fecha visualmente pronto pra apresentação ao Julio (falta apenas #4d —
  job manual — pra fechar o bloco funcional)
- Regra de adoção em vigor: qualquer JSX/estilo novo daqui pra frente consome
  tokens e componentes do design system; componente inexistente = pausa e
  reporta, não improvisa

**Responsável:** Gattiboni (validação) · Claudinho (spec/arquitetura) · Codinho
(implementação)

---

## 2026-07-20 — CRM: idempotência real no /cadastro (Emenda D) — fix de bug em produção

### Contexto

Bug em produção descoberto 2026-07-19 (~22:55 BRT): submits do `/cadastro`
falhavam com mensagem "Não deu pra salvar" no step 18. Reportado pelo Julio
(esposa dele tentou se cadastrar) e reproduzido pelo Alan. Log do Postgres
identificou a causa em 30 segundos: `raise exception 'invalid_submission_id'` na
`submit_cadastro`, linha 21 — validação órfã deixada pela Emenda C, que copiou a
checagem da `submit_anamnese` sem que o front implementasse o campo.

Rota decidida: implementar idempotência real no `/cadastro` espelhando o padrão
da anamnese. Alinhado com a decisão #023 (idempotência como padrão para submits
públicos). Alternativa descartada: remover a validação e viver sem idempotência
no cadastro, o que criaria exceção conceitual.

### Adicionado

- **Banco (via MCP):** índice único parcial
  `events_cadastro_submission_id_unique` em `public.events` sobre
  `((payload->>'submission_id'))` filtrado por
  `event_type = 'form.cadastro_submitted'`. Chaves NULL não colidem em Postgres,
  então events antigos sem submission_id não são afetados. Anamnese usa
  event_type diferente, também sem conflito.
- **Front (`src/app/(cadastro)/CadastroForm.tsx`):**
  `const [submissionId] =
  useState(() => crypto.randomUUID())` gerado uma vez
  no mount. Injetado em `buildPayload()` como `submission_id: submissionId`.
  UUID preso ao mount → "tenta de novo" após erro reusa o mesmo id (efeito
  desejado). F5 gera id novo (idem anamnese).
- **Server Action (`src/app/actions/people.ts`):** campo
  `submission_id: z.string().uuid()` no `cadastroPayloadSchema`, repassado no
  payload da RPC. Dicionário `RPC_EXCEPTIONS` + função `translateRpcError()`
  espelhando o padrão da `anamnese.ts:213-227`. Aplicado no ramo de erro da RPC
  — resultado: `error.message` cru do Postgres nunca mais vai direto pro client,
  sempre uma string controlada.

### Alterado

- **RPC `submit_cadastro` (via MCP):** curto-circuito idempotente logo após a
  validação de `submission_id` e antes de qualquer read/write em `people`. Se já
  existe event `form.cadastro_submitted` com aquele `submission_id`, retorna
  `{status:'ok', person_id:<existente>, duplicate:true}` sem re-executar upsert,
  consents, motivations ou event. O INSERT final em `events` agora inclui
  `submission_id` no `payload` (permite o curto-circuito funcionar em requests
  subsequentes).
- **`handleSubmit` do CadastroForm:** lê `r.message` / `r.reason` do retorno da
  action com fallback pro texto genérico atual. Sem essa leitura, o dicionário
  de mensagens ficaria morto (dívida evitada durante o α do Codinho —
  divergência D3 da spec).

### Não alterado

- `submit_anamnese`, `AnamneseForm`, `anamnese.ts` — intocados. Padrão original
  preservado; o cadastro se alinhou a ele.
- Regras da Emenda C (RPCs respeitam `admin_locks`) — intocadas.
- Schema das tabelas (`people`, `events`, `consents`, `motivations`) — intocado.
  Apenas RPC + índice.

### Validado

- α (Codinho): `tsc --noEmit` limpo, `next build` compilou em 8.2s,
  `npm run lint` com os 2 erros pré-existentes de `CadastroForm.tsx`
  (react-hooks/refs, dívida rastreada anterior). Diff final: 37 inserções, 5
  deleções → ~22 linhas líquidas. Grep confirmou simetria com anamnese (6 → 11
  ocorrências de `submission_id|submissionId`).
- β (Comet + MCP):
  - **Rodada 1** — cadastro normal (Comet, `localhost:3001`): pessoa nova "João
    Silva Teste" gravou 1 people + 1 event com `submission_id` no payload + 2
    consents. Tela final "Pronto. Cadastro atualizado."
  - **Rodada 2** — idempotência (Claude via MCP, 2 calls com mesmo
    `submission_id`): primeira retorna `{status:'ok', person_id:X}`, segunda
    retorna `{status:'ok', person_id:X, duplicate:true}`. Contagem pós-testes: 1
    people, 1 event, 1 consent, 1 motivation (zero duplicação).
  - **Rodada 3** — paralelismo (Comet, 2 abas normais em `localhost:3001`): "Ana
    Paralela A" e "Beatriz Paralela B" gravaram como pessoas distintas com
    `submission_id` distintos, nenhuma com `duplicate`.
- Pessoas de teste removidas pós-validação (4 pessoas, 4 events, 7 consents, 2
  motivations deletados via MCP).

### Migrations aplicadas via MCP (histórico honesto)

1. `emenda_d_idempotencia_cadastro` — índice + RPC nova. Erro no primeiro
   design: campo de retorno chamado `idempotent` (divergia do padrão `duplicate`
   da anamnese).
2. `emenda_d_rename_idempotent_to_duplicate` — padroniza campo com anamnese.
   Decisão do Alan durante o α do Codinho: consistência entre os dois forms
   públicos vale mais que semântica isolada.
3. `emenda_d_fix_ambiguous_payload` — corrige `payload->>'submission_id'` para
   `events.payload->>'submission_id'` no SELECT interno de idempotência. Erro
   descoberto durante β Rodada 1: `payload` é ambíguo (parâmetro da função +
   coluna de `public.events`). Log do Postgres deu o diagnóstico em uma linha.

### Dívidas rastreadas (não relacionadas à Emenda D)

- Trigger `sync_people_location` usa tipo `geography` sem qualificar schema.
  Quebra em chamadas com search_path restrito (ex: MCP direto sem `extensions`).
  Não afeta produção — o front sempre envia lat/lng num contexto onde o trigger
  encontra o tipo. Dívida real, prioridade baixa.
- Repo ainda não tem `supabase/migrations/` versionado. Migrations agora ficam
  no schema `supabase_migrations` do próprio Supabase (via MCP). Divergência de
  versionamento a resolver depois.

### Impacto

- Bug crítico em produção resolvido. `/cadastro` volta a funcionar
  ponta-a-ponta.
- Cadastro agora tem idempotência real: duplo submit ou refresh no meio do envio
  não duplica consents/events/motivations.
- Padrão de mensagens de erro no `/cadastro` alinhado com anamnese
  (`RPC_EXCEPTIONS` + `translateRpcError()`).

**Responsável:** Gattiboni (validação + aplicação SQL via MCP orquestrado por
Claudinho) · Claudinho (spec, correção dos bugs de SQL, execução das migrations
via MCP, roteiros β) · Codinho (implementação código de aplicação)

---

## 2026-07-20 — CRM: idempotência real no /cadastro (Emenda D) — fix de bug em produção

### Contexto

Bug em produção descoberto 2026-07-19 (~22:55 BRT): submits do `/cadastro`
falhavam com "Não deu pra salvar" no step 18. Reportado pelo Julio (esposa dele
tentou se cadastrar) e reproduzido pelo Alan. Log do Postgres apontou:
`raise exception 'invalid_submission_id'` na `submit_cadastro` — validação órfã
deixada pela Emenda C, que copiou a checagem da `submit_anamnese` sem que o
front implementasse o campo. Rota decidida: implementar idempotência real
espelhando a anamnese (decisão #023 estabeleceu idempotência como padrão para
submits públicos). Alternativa descartada: remover a validação, que criaria
exceção conceitual entre os dois forms.

### Adicionado

- **Banco (via MCP):** índice único parcial
  `events_cadastro_submission_id_unique` em
  `public.events ((payload->>'submission_id'))` filtrado por
  `event_type = 'form.cadastro_submitted'`. NULL não colide; events antigos e
  anamnese (event_type diferente) não são afetados.
- **Front (`src/app/(cadastro)/CadastroForm.tsx`):**
  `const [submissionId] = useState(() => crypto.randomUUID())` no mount,
  injetado em `buildPayload()`. UUID preso ao mount → "tenta de novo" após erro
  reusa o mesmo id; F5 gera novo (idem anamnese). `handleSubmit` passou a ler
  `r.message`/`r.reason` com fallback pro texto genérico.
- **Server Action (`src/app/actions/people.ts`):**
  `submission_id: z.string().uuid()` no `cadastroPayloadSchema`, repassado no
  payload da RPC. Dicionário `RPC_EXCEPTIONS` + `translateRpcError()` espelhando
  `anamnese.ts:213-227`, aplicado no ramo de erro — `error.message` cru do
  Postgres nunca mais vai direto pro client.

### Alterado

- **RPC `submit_cadastro` (via MCP):** curto-circuito idempotente após a
  validação de `submission_id`, antes de qualquer write. Se já existe event
  `form.cadastro_submitted` com aquele id, retorna
  `{status:'ok', person_id, duplicate:true}` sem re-executar nada. INSERT final
  em `events` inclui `submission_id` no payload.

### Não alterado

- `submit_anamnese`, `AnamneseForm`, `anamnese.ts` — intocados. O padrão
  original é a referência; o cadastro se alinhou a ele.
- Regras da Emenda C (`admin_locks`) — intocadas.
- Schema das tabelas — intocado. Apenas RPC + índice.

### Migrations aplicadas via MCP (histórico honesto — 4, não 1)

1. `emenda_d_idempotencia_cadastro` — índice + RPC com idempotência. Dois erros
   embutidos, descobertos nas etapas seguintes.
2. `emenda_d_rename_idempotent_to_duplicate` — campo de retorno padronizado com
   a anamnese (`duplicate`, não `idempotent`). Decisão do Alan durante o α do
   Codinho: consistência entre os dois forms públicos.
3. `emenda_d_fix_ambiguous_payload` — `payload->>'submission_id'` →
   `events.payload->>'submission_id'` no SELECT de idempotência. `payload` é
   simultaneamente parâmetro da função e coluna de `events`; Postgres rejeita a
   ambiguidade. Descoberto no β Rodada 1 (log: "column reference payload is
   ambiguous").
4. `emenda_d_restore_original_header` — **remove o `SECURITY DEFINER` +
   `SET search_path TO 'public','pg_temp'`** introduzidos indevidamente na
   migration 1. O header foi inventado na reescrita sem ter visto o original (o
   prosrc extraído do banco continha só o corpo). O search_path fixado excluía o
   schema `extensions`, onde vive o tipo `geography` (postgis) — o trigger
   `sync_people_location` explodia com "type geography does not exist" (42704)
   sempre que lat/lng vinham preenchidos. Com lat/lng null (teste MCP sem
   coordenada; Comet rápido demais pro geocoding resolver), o IF do trigger
   pulava o cast e o bug ficava invisível — só apareceu no teste real em prod
   com geocoding resolvido. Header restaurado ao estado do snapshot `5d663c4`
   (invoker, sem search_path), idêntico à `submit_anamnese`. Diagnóstico fechado
   por investigação dupla: Claude leu o estado do banco via MCP (`proconfig`,
   schema do postgis), Codinho leu o histórico do repo
   (`git log -S"search_path"` provou que a string nunca existiu no snapshot
   antes do commit da Emenda D).

### Validado

- α (Codinho): `tsc --noEmit` limpo, `next build` 8.2s, lint com apenas os 2
  erros pré-existentes de `CadastroForm.tsx`. Diff ~22 linhas líquidas. Grep: 6
  → 11 ocorrências de `submission_id|submissionId`, simetria cadastro/anamnese.
- β em 3 rodadas:
  - Rodada 1 — cadastro normal (Comet, `localhost:3001`): PASS. 1 people + 1
    event com submission_id + 2 consents, transação única.
  - Rodada 2 — idempotência (Claude via MCP, 2 calls com mesmo submission_id):
    PASS. Segunda chamada retorna `duplicate:true` + mesmo person_id; contagem
    pós-teste 1/1/1/1 (zero duplicação).
  - Rodada 3 — paralelismo (Comet, 2 abas): PASS. 2 person_id distintos, 2
    submission_id distintos, nenhum duplicate.
- Pós-fix do header (migration 4): submit com lat/lng preenchidos via MCP grava
  e `location` é populado pelo trigger (`location_gravou=true`).
- **Teste final em produção (Alan, `cadastro.flaghaus.art`, fluxo completo com
  geocoding real): PASS — "Pronto. Cadastro atualizado."**

### Limpeza

Banco de produção zerado pós-validação pro início de uso real do Julio: 13
people, 9 jobs, 21 events, 47 consents, 13 motivations, 4 clinical_records (tudo
dummy de teste acumulado) + o registro do teste final. Deleção via MCP, ordem
filhos → pais.

### Dívidas rastreadas

- Repo sem `supabase/migrations/` versionado. As 4 migrations da Emenda D
  ficaram registradas no schema `supabase_migrations` do Supabase (via MCP), não
  no repo. Divergência de versionamento a resolver.
- **Corrigido registro anterior:** a "dívida do trigger `sync_people_location`
  sem qualificar geography" apontada durante o β NÃO era dívida — o trigger
  estava correto o tempo todo. O quebrado era o search_path inventado na
  migration 1. Removida da lista.

### Impacto

- Bug crítico em produção resolvido, confirmado por teste real ponta-a-ponta.
- `/cadastro` com idempotência real: duplo submit/refresh não duplica
  consents/events/motivations.
- Padrão único entre os dois forms públicos: mesmo campo de retorno
  (`duplicate`), mesmo padrão de erro (`RPC_EXCEPTIONS` +
  `translateRpcError()`), mesmo header de RPC (invoker, sem search_path).
- Banco limpo pro uso real.

**Responsável:** Gattiboni (validação, teste final em prod) · Claudinho (spec,
migrations via MCP — incluindo os 3 erros próprios e suas correções —, roteiros
β, limpeza) · Codinho (código de aplicação, investigação do repo que fechou o
diagnóstico do header)

---

## 2026-08-10 — CRM: fundação de dados, tela de Cadastros e operação do Julio (Blocos 1–5)

Sessão de 09–10/08. Cinco blocos de um plano de sete, executados em sequência
com β individual por bloco e commit único no fecho. Abre com auditoria de estado
real (docs/_auditoria/estado_real_20260809.md) que corrigiu três registros
falsos da memória de trabalho: #4d e observações vivas nunca foram implementados
(agora foram), e a Emenda C já estava aplicada nas RPCs (comentários do código é
que mentiam).

### Adicionado

- **`jobs.scheduled_at timestamptz` — a data da sessão existe no modelo.**
  Migration `add_scheduled_at_and_admin_views` via MCP.
- **Status operacional computado — views `v_person_operational_status`,
  `v_person_last_interaction`, `v_admin_cadastros`.** 8 slugs com precedência
  (sessao_marcada > agendar > orcamento_enviado > orcar > sem_resposta > inativo
  180d > cliente > novo), `is_returning` como flag booleana (executado
  - job aberto), `attention_rank` 1–8 pra ordenação server-side via PostgREST.
    Última interação com taxonomia por prefixo (form.% = customer > outros =
    operational > admin.% = admin) — edição interna nunca faz cliente parecer
    engajado, provado ao vivo: 17 eventos de backfill + edições de UI, zero
    contaminação. Extensão `unaccent` + `f_norm(text)` immutable pra busca.
    TRAP: `create or replace view` pode resetar reloptions — toda alteração de
    view reaplica `security_invoker` e revoke (ver Corrigido).
- **Tela `/admin/cadastros` + sidebar do admin.** Funil + Cadastros (bottom nav
  no mobile com safe-area), contagem real, busca server-side por
  nome/telefone/email/instagram normalizados (telefone em formato solto: "(11) 9
  7349" acha), filtros e ordenações como dropdowns por coluna (multi-select,
  contador, Limpar único, estado 100% na URL), paginação 25/50, inline edit
  restrito (canal, bairro, VIP, atenção — status é computado e muda pelo Funil),
  estados vazios diferenciados. Headers em ícone puro (lucide, mesmo set da
  sidebar) com title + aria-label; tooltips incondicionais em Nome e Última
  interação; larguras `minmax(0, …)` com nome como elástica prioritária (antes:
  460px fixos deixavam ~68px pro nome). Zero dado clínico/consent/nascimento na
  lista, por design.
- **#4d — criação manual de job na ficha** (atalho no inline edit da lista).
  Status derivado, sem dropdown: nasce `quoted`; com data + checkbox "sessão já
  combinada" nasce `confirmed` (carimbos `quoted_at`/`confirmed_at` pela mesma
  regra do updateJob). Evento `job.created_manual`. Fuso: datetime-local
  interpretado como America/Sao_Paulo fixo em `admin/_ui/format.ts` — ponto
  único de mudança se o DST voltar. Funil e ficha exibem a data da sessão
  (micro-linha, sem coluna nova).
- **Observações vivas** — `people.extra_data.admin_notes`, merge por spread
  (bairro/instagram/locks intactos), nota apagada remove a chave. Evento
  `admin.person_updated {field:'admin_notes', cleared}` — zero conteúdo no
  payload. Nunca aparece em lista/busca; botão Salvar só quando há mudança; erro
  não reverte o texto digitado.
- **Exclusão de pessoa pela UI** — soft-delete (pessoa + todos os jobs com
  `deleted_at is null`, incluindo executed/cancelled, pra não deixar linha
  órfã), modal com digitação do nome reconferida no server (sem acento/caixa;
  aceita dígitos do telefone), evento `admin.person_deleted` ANTES do carimbo —
  se o evento falha, aborta. Hard delete proibido.
- **`docs/legal/consentimento_cadastro_v1.md`** — texto legal congelado que
  `cadastro-v1-2026-07` referencia (antes apontava pro nada);
  consentimento_anamnese_v1.md §fonte virou ponteiro.
- **`docs/_auditoria/estado_real_20260809.md`** — auditoria repo × docs × banco
  que abriu a sessão.

### Alterado

- **Geocoding do autocomplete finalmente grava coordenada.** Causa real do
  buraco de 17/22 sem geo: `geo.ts` descartava `feature.geometry` do Photon — as
  coords nunca existiram no estado; só o botão de GPS gravava (explica os 5/22
  com geo). Fix: `extractCoords()` com validação de faixa, coords no
  `PlaceSuggestion`, `adoptCoords()` na seleção, `coordOriginRef` descarta
  coords se o usuário digita por cima do campo que as originou (GPS nunca é
  destruído). AnamneseForm ganhou de graça (GeoFields compartilhado). Fim do
  silêncio: 7 pontos de log (o único server-side é o warn de submit sem
  coordenada em people.ts, com submission_id — a cadeia roda client-side por
  design, #023).
- **Backfill de geo: 22/22 pessoas com coordenada.** 17 registros reprocessados
  via Photon pelo Chrome + UPDATE via MCP, com 17 eventos `admin.geo_backfill`
  (payload provider/precision) como procedência. Quality gate real: 1ª rodada
  sem bias devolveu 2 lixos (CD da GM em Sorocaba pra "Centro"; Indaiatuba pra
  "Jardim Iris") — recusados e refeitos com bias `lat=-23.5505&lon=-46.6333`, o
  mesmo do app.
- **`policy_version` no /cadastro espelha a anamnese** — constante
  `POLICY_VERSION_CADASTRO` reafirmada no server (Zod não ganhou campo; o form
  manda booleans, decisão estrutural do Codinho). O coalesce no banco vira
  defesa em profundidade, deixa de ser dívida.
- Next 16.2.9 → 16.3.0 + `npm audit fix` (0 vulns, matou 6 high).
- Comentários mentirosos da Emenda C corrigidos (admin-people.ts,
  PersonEdit.tsx) — as RPCs JÁ respeitavam locks, verificado no banco.
- `scripts/moas.mjs` ganhou seção de views (o script só coletava relkind r/p —
  MOAS não conseguia refletir as views), ordem topológica, `moas:check`
  idempotente. Snapshot regenerado com security_invoker e ACLs visíveis.
- Ordenação "Precisa de atenção" migrou de ranking em memória (projeção dupla,
  teto 2000 com aviso) pra `order by attention_rank` direto — a lista nunca mais
  mente sobre o próprio tamanho. Constante duplicada no front foi deletada em
  vez de renumerada (uma fonte de verdade só).

### Removido

- Rota `/__health` inteira + `findPersonByPhone` órfã. Sem substituto, por
  decisão.

### Corrigido — vazamento de PII em produção (janela de ~1 dia)

As 3 views do Bloco 3 foram criadas pelo Claudinho sem `security_invoker` e com
GRANT a anon — view roda como owner e ignora RLS: nome, telefone, email,
instagram e bairro das 22 pessoas legíveis com a anon key do bundle. Furo pego
pelo Codinho na validação de contrato (advisor: 3× ERROR security_definer_view).
Fix na mesma sessão: `security_invoker = on` + `revoke anon/authenticated` nas 3
views; verificação empírica pós-fix: `set role anon` → permission denied;
advisor limpo. Regra de revisão nova registrada: view exige conferir
reloptions + grants, não só a RLS da tabela base (Decisão #032).

### Validado (β)

- Bloco 1: /__health 404; cadastro 18 steps + anamnese 27 steps com fake
  (+5511977770001) → pessoa, 5 consents com policy_version, 1º job da história
  do banco, Fila populada; limpeza → 22 ativas.
- Bloco 2: fake 0002 seleciona sugestão → lat -23.5925361 / lng -46.6357123 no
  banco (1ª coordenada via autocomplete); fake 0003 digita por cima → null +
  warn no terminal do dev server com submission_id. Botão de GPS não testado em
  runtime (caminho não tocado pelo fix; coberto por leitura).
- Bloco 3: 22 reais conferidos + 6 pessoas sintéticas exercitando todos os
  branches do CASE (sessao_marcada/agendar/orcamento_enviado/sem_resposta/
  inativo com created_at −200d/orcar+is_returning). Regra de ouro provada com os
  17 eventos admin reais do backfill: li_contaminada = 0.
- Bloco 4: desktop + mobile (500–657px, mínimo físico do Chrome; 390 real fica
  pro iPhone), busca solta, dropdowns, Z–A via ?sort=nome_desc, filtro vazio,
  inline edit VIP → banco → evento → última interação intacta → toggle off.
  Falha simulada de inline edit coberta por leitura, não por β.
- Bloco 5: job manual → `confirmed` derivado, 15/08/2026 14:00 BRT correto no
  banco (UTC + conversão), Funil "Aguardando sessão" com data, lista com badge
  "Sessão marcada" + Próxima sessão; validação de erro testada sem querer (ano
  202614 → "Data da sessão inválida" com form preservado); nota persiste a
  reload com evento sem conteúdo; exclusão → contagem 21 → evento antes do
  deleted_at confirmado por timestamp → restauração via MCP.
- Estado final do banco: 22 ativas, 0 jobs, 0 fakes ativos, 22/22 com geo.

### Dívidas rastreadas

- `supabase/migrations/` segue não versionado no repo — mesma pendência da
  Emenda D, agora com 4 migrations novas desta sessão no schema do Supabase
  (add_scheduled_at_and_admin_views, fix_views_security_and_attention_rank,
  add_label_job_created_manual + as da Emenda D).
- Copy do consent LGPD não menciona os 12 meses de validade que o banco registra
  (valid_until) — pendência de copy, confirmada em tela no β.
- 2 erros ESLint pré-existentes em CadastroForm.tsx:159-160 (+2 em
  design_system_v1/, fora de src/).
- Procedência GPS × centroide sem coluna no schema — adiada por decisão (#029);
  eventos de backfill dão rastreio parcial.
- Teste mobile em 390px reais pendente (iPhone do Julio).
- Bloco 6 (outreach/convites) condicionado à resposta do Julio sobre contatos e
  agenda.

### Impacto

- Julio abre o admin e vê quem se cadastrou — a resposta direta à ata de 09/08
  ("dado invisível = dado inexistente").
- Pipeline completo funcionando de ponta a ponta pela 1ª vez: job manual →
  status computado → Funil → lista, num só fluxo de dados.
- Base 100% geocodificada alimenta o mapa de calor de bairros do planejamento de
  mídia.
- Vazamento de PII fechado no mesmo dia em que nasceu, com regra de revisão pra
  não renascer.

**Responsável:** Gattiboni (aprovações α, carimbos visuais, feedback de UI que
virou os Adendos 3 e 4) · Claudinho (specs, migrations via MCP — incluindo o
vazamento próprio e sua correção —, backfill, roteiros e execução dos β via
Chrome+MCP) · Codinho (código de aplicação dos 5 blocos, detecção do vazamento,
diagnóstico do geocoding com arquivo:linha)

---

## 2026-08-18 — CRM: interesse no cadastro + tipo de serviço e artista no job (P1)

Pré-requisito do Bloco 6. O estúdio passou a operar dois serviços (tatuagem e
piercing) e mais de um artista (Julio; Lethicia no piercing; guests sazonais no
horizonte). Três entregas num commit: o `/cadastro` pergunta o interesse da
pessoa, o job manual ganha tipo e artista, e o histórico exibe os dois.
Migration aplicada por fora (MCP) antes do código, como sempre.

### Adicionado

- **`jobs.service_type` + `jobs.artist` — o modelo sabe o que foi feito e por
  quem.** Migration `add_service_type_and_artist_to_jobs` (versão
  20260818040603), via MCP. `service_type text not null default 'tattoo'` com
  check `in ('tattoo','piercing')`; `artist text not null default 'julio'` como
  **texto livre** — guest entra e sai sem migration (pedido do Julio na call de
  11/08). Snapshot `docs/db/schema.sql` regenerado (`npm run moas`) e diffado
  contra `29c6101`: exatamente 4 hunks esperados, zero surpresas. TRAP: as
  colunas nasceram sem `comment on column` — ver Pendências.
- **Step de interesse no wizard `/cadastro`** (step 8 de 19 no fluxo novo):
  Tatuagem/Piercing/Os dois, obrigatório (Alert em branco testado), gravado em
  `extra_data.interest` (`tattoo`/`piercing`/`both`). **Zero mudança na RPC** —
  o merge de `extra_data` do `submit_cadastro` engole a chave nova; idempotência
  por `submission_id` intacta. Returning não é reperguntado: wizard encolhe
  19→14 steps e o `interest` gravado é preservado. Eventos carregam
  `mode: new/returning`.
- **Tipo e artista no job manual** (`NewJob.tsx` + `admin-jobs.ts`): radio
  Tatuagem/Piercing + artista Julio/Lethicia/texto livre, defaults nos valores
  do banco. Validação server-side espelha o check do banco; artista trim +
  lowercase no banco, inicial maiúscula na UI. Payload do `job.created_manual`
  ganhou os dois campos. Derivação de status intocada (`quoted`/`confirmed`).
- **Exibição no histórico da pessoa** (`people/[id]/page.tsx`): micro-linha
  "Piercing · Lethicia" / "Tatuagem · Julio" por job, no padrão visual da ficha.

### Validado (β) — 6/6, em produção via dev local

- β1: cadastro fake escolhendo Piercing → `extra_data->>'interest'` = `piercing`
  no banco.
- β2: mesmo telefone repete o wizard → fluxo returning, pergunta ausente,
  `interest` preservado (não sobrescrito nem apagado).
- β3: job manual Piercing + Lethicia → `piercing | lethicia` (lowercase), status
  `quoted`, evento `job.created_manual` com os 2 campos no payload.
- β4: job sem tocar nos campos novos → `tattoo | julio` (defaults do banco).
- β5: micro-linhas "Piercing · Lethicia" e "Tatuagem · Julio" na ficha,
  capitalizadas.
- β6: 390px — CDP do Codinho (19 steps + NewJob, zero overflow em 390×844
  real) + smoke visual sem overflow. Ressalva honesta: o resize de janela no
  Windows não aplicou 390 reais no browser do β final.
- Limpeza: soft-delete pela UI com confirmação por nome, `deleted_at` setado,
  evento `admin.person_deleted` gravado, base de volta a 24 ativas.
- Bônus validado de graça no caminho: modal de exclusão (copy honesta sobre
  reversibilidade), eventos de auditoria com e-mail do operador, badge "A orçar"
  na derivação de status.

### Incidente registrado (fora do escopo do P1)

- Crash "Jest worker" no `next dev` (Turbopack, Windows) ao compilar a árvore
  `/admin` — reproduzível 2×, **não é código do P1**: build de produção compila
  e roda tudo, provado nesta sessão. Workaround: `npm run build` + `npm start`
  pra validação local quando o dev quebrar. Investigação fica fora do ciclo.

### Pendências reconhecidas

- `comment on column` ausente em `jobs.service_type` e `jobs.artist` — gap
  cosmético do snapshot, entra na próxima migration que tocar a tabela.
- `supabase/migrations/` segue não versionado — mesma pendência das entradas
  anteriores, agora com `add_service_type_and_artist_to_jobs` na conta.
- Copy do consent LGPD sem os 12 meses de validade (herdada de 2026-08-10).
- 2 erros ESLint pré-existentes em CadastroForm.tsx:159-160 (herdada).
- 390px em iPhone físico do Julio segue pendente — o CDP 390×844 atenua, não
  fecha (herdada).
- Anamnese de piercing: bloco clínico é entrega separada, aguardando validação
  de conteúdo.
- Bloco 6 condicionado à base de contatos do Julio (herdada).

### Decisões relacionadas

- Decisão #034 — service_type com check, artist como texto livre.
- Decisão #035 — interesse em extra_data, perguntado uma vez, RPC intocável.

---

## 2026-08-23 — CRM: Calendário vivo (espelho Google + write-through) + Tags nível contato

A maior entrega desde a fundação. O Google Calendar do estúdio vira cidadão do
CRM: espelho local sincronizado, página de calendário com três vistas, criação e
reagendamento pelo admin escrevendo NO Google, bandeja de vínculo
evento→cliente, e tags nível contato como fundação transversal (ficha → lista →
calendário). Processo novo estreado: contrato de-para aprovado antes do banco,
migrations via MCP com rito dry-run→ok→aplicar, mock HTML funcional aprovado
antes de qualquer linha de código.

### Banco (3 migrations via MCP, contra o contrato aprovado)

- `add_tags_foundation`: catálogo `tags` (slug UNIQUE imutável = identidade) +
  `people.tags text[]` com GIN. Sem junção, sem FK — órfã é regra de UI.
- `add_calendar_mirror`: `calendar_sources` (plural desde o berço, seed da
  agenda "Horarios Flag Haus") + `calendar_events` (18 colunas, propriedade de
  campo Google-owned × CRM-owned documentada em comment) + RPC
  `calendar_events_between` — fonte única: espelho vivo ∪ aniversários com
  recorrência anual resolvida NO SQL em America/Sao_Paulo (virada de ano
  provada: 5+3 na janela dez→jan; 29/02 clampa).
- `add_service_type_to_calendar_events`: `service_type` nullable
  (tattoo|piercing, NULL pra evento sem cara de sessão), mesmo vocabulário de
  `jobs.service_type` — fecha o ciclo agenda→job. Backfill dos 105 exato
  (65/33/7) + RPC recriada expondo o campo.
- Rito completo nas três: RLS + 4 policies deny + revoke; comments em TODAS as
  colunas desde o berço (gap do P1 não se repetiu); advisor sem ERROR.

### Adicionado

- **Sync incremental por token** (−90d/+400d na primeira rodada), upsert por
  chave externa respeitando propriedade de campo: Google sobrescreve os campos
  dele, `origin` preservado, vínculo/flags manuais intocáveis. Cancelou no
  Google → `status='cancelled'`, nunca DELETE. Matcher de telefone na descrição
  (util canônico de phone, match único; 0/sem match/2+ telefones = bandeja,
  ambiguidade é humano). Parser de artista/categoria/tipo por criador e
  keywords; guest NÃO é adivinhado (correção manual trava flag). Cron 2x/dia +
  botão "Sincronizar agora" com resultado na tela e carimbo.
- **Página `/admin/calendario`** (sidebar + bottom nav): vistas Mês/Semana/
  Agenda, navegação Hoje/◀ ▶, cards com cadeado/ícone/hora/cor por categoria
  (Sessões oxblood · Aniversários dourado · Outros granito), "+N mais" contando
  DEPOIS dos filtros, drawer com detalhe/pessoa/tags/Abrir ficha, chips de
  categoria + filtro de artista (evento sem artista não some), aniversários
  direto do cadastro, vista+data na URL e filtros em localStorage, 390px.
- **Write-through**: form "Novo evento" cria NA agenda do Google e reflete no
  espelho (`origin='crm'`); ao vincular pessoa, a descrição já sai no padrão com
  telefone — o Julio usa a convenção sem perceber. Drag e edição só em evento do
  CRM (patch Google→espelho; falha no Google = nada persiste local). Cadeado
  protege os CAMPOS do Google; metadados CRM (pessoa, artista, categoria, tipo)
  são editáveis em qualquer evento pela seção "Classificação no CRM — não vai
  pro Google".
- **Bandeja de vínculo**: eventos do Google sem cliente, com busca e vínculo em
  linha (`match_source='manual'`, nunca sobrescrito pelo matcher; vincular NÃO
  reescreve o Google). Janela rolante de ~90 dias + futuro — evento velho
  envelhece pra fora da bandeja em vez de acumular culpa.
- **Tags nível contato** (doc normativo em `docs/`): catálogo com indireção
  slug→(nome,cor) resolvida no render — rename/recolor dispersam sem tocar
  contato; criar inline cria E aplica com cor automática da paleta (8 hexes
  próprios, contraste ≥4,5:1 em teste determinístico); desativar bloqueia
  entrada, preserva estoque e destrava saída; excluir sem cascata gera órfã
  cinza removível (degrada pro slug cru, nunca quebra); confirmação de exclusão
  embutida na linha com copy honesta. Ficha com editor completo + modal
  Gerenciar; lista `/admin/cadastros` filtra por tag (slug na URL); calendário
  filtra por "Tag do cliente" com semântica ESTRITA + faixa de aviso
  obrigatória + Limpar.

### Validado

- Review funcional completo via browser (Claudinho) com prova de banco em cada
  passo: sync 2x → 105 linhas/105 chaves (idempotência); parser 65/33/7 idêntico
  ao dry-run; vínculo manual e desvínculo com resíduo zero; ciclo de vida
  INTEIRO de tags (criar → colisão de slug com mensagem certa → rename com slug
  imutável → recolor → desativar/reativar → filtros → excluir → órfã → remover)
  terminando em `tags=0, pessoas_com_tag=0` por query; filtro estrito do
  calendário escondendo evento sem contato COM a faixa; virada de ano dos
  aniversários no SQL.
- Prova com a agenda VIVA: sync incremental trouxe só os deltas do fim de semana
  (9 novos · 3 atualizados), todos classificados pelo parser novo, com contador
  e bandeja atualizando sem reload.
- Codinho: tsc/build limpos por bloco, dry-run do sync contra a agenda real,
  teste da paleta, CDP 390×844 sem overflow.
- Write-through (criar no admin→Google, drag, sobrescrita Google→espelho):
  validado pelo Codinho em desenvolvimento; carimbo final em produção é o smoke
  pós-deploy do plano (evento de teste descartável).

### Corrigido na esteira (rodada 2)

- Contador da Bandeja não atualizava pós-sync/pós-vínculo (achado do review) —
  corrigido e provado com dado vivo (103→112 sem reload).
- Campo Tipo do form nascia sem persistência — resolvido pela migration 3 +
  fiação completa (parser, form, drawer).

### Comportamentos documentados (não são bugs)

- Bandeja com janela rolante: o espelho guarda −90d do sync; a bandeja mostra
  ~90d+futuro de hoje. Contadores podem divergir do total do espelho conforme os
  dias passam — deliberado.
- Linhas `cancelled` ficam no espelho como histórico inerte (a RPC filtra).
- Congelamentos esporádicos de ~30s do renderer em dev (Windows/Turbopack,
  parente do incidente Jest worker do P1) — observar em produção antes de culpar
  código.
- `npm run moas` não exporta comments de coluna — os comments EXISTEM no banco;
  gap é do gerador de snapshot, anotado.

### Pendências reconhecidas

- Smoke de produção pós-deploy (write-through com evento descartável) — Fase 6
  do plano.
- `v_admin_cadastros` não projeta tags — filtro da lista usa 2 queries
  (funcional, volume atual folga); projetar na próxima migration que tocar a
  view, reaplicando o rito invoker/revoke da Decisão #032.
- Herdada: copy LGPD 12 meses; ESLint CadastroForm; 390 em iPhone físico.

### Decisões relacionadas

- #036 (arquitetura do calendário) · #037 (modelo de tags) · #038 (SQL não
  versiona; de-para é o artefato)

---

## 2026-12-11 — CRM: remarcar sessão, sessão X de Y e sinal perdido (dez/2026, itens 1–3)

### A agenda do Julio para de mentir pro CRM

Três pedidos do Julio na reunião de 08/12, resolvidos em cima da mesma action:
remarcar e dar baixa num Salvar só, contar as sessões de um projeto e registrar
o sinal que ficou quando o cliente sumiu. Nenhum status novo: `job_status` segue
com os cinco valores e os 84 jobs existentes não mudam de comportamento. Código:
8 arquivos alterados (+1.204 −121) e 2 novos (204 linhas).

### Adicionado

- **Remarcar sessão (`updateJob` + detalhe do job):** `scheduledAt` entra no
  `updateJob` (string de `datetime-local` em horário de São Paulo, `null` limpa,
  ausente não mexe). Comparação por instante, não por texto (PostgREST devolve
  `+00:00`, `toISOString` devolve `Z`). Histórico em
  `jobs.extra_data.reschedules`, array de `{from, to, at, by, source}` gravado
  no MESMO update; a data original é sempre `reschedules[0].from`. Só gera
  entrada quando havia data e ela mudou: nulo virando data é agendar, não
  remarcar. `reschedules` que não seja array (ou `extra_data` que não seja
  objeto) recusa a gravação em vez de sobrescrever. Guarda de concorrência por
  `updated_at` apenas quando o update escreve `extra_data`. Detalhe do job
  ganha o campo "Data da sessão" e as linhas "Data original da sessão" e
  "Remarcações". `format.ts` ganha `spDateTimeLocal` (instante → relógio de SP).
- **Sessão X de Y:** checkbox "Mais de uma sessão" no Novo job e no detalhe;
  marcado, libera "Sessão X de Y" e, com X ≥ 2, "Continuação de" (jobs da mesma
  pessoa que podem ser cabeça, ou "Sessão anterior não está no CRM"). Ligar a
  sessão 2 a um job que era sessão única promove ele a sessão 1 sozinho, com
  evento `admin.job_updated` de `reason: 'linked_session'` no job da cabeça. O
  "de Y" é editável em qualquer sessão e a action grava na cabeça. Bloco
  "Projeto" no detalhe lista as sessões com data, status e valor, e soma os
  executados. Rótulo curto ("2/3", ou "3" com total em aberto) no Funil e na
  ficha.
- **Sinal perdido:** campo "Sinal" no Novo job, no detalhe e no Funil. O
  seletor de Status ganha a opção "Sinal perdido", que NÃO é status: grava
  `status='cancelled'` + `deposit_kept=true`. No Funil, com a opção escolhida,
  o campo de valor da linha vira "Sinal" já preenchido, e um Salvar manda
  cancelado, marca e valor. Reabrir o job zera a marca no mesmo update. Etiqueta
  "Sinal perdido" com o valor na ficha e no bloco Projeto.
- **`src/lib/domain/job-session.ts` e `job-outcome.ts`:** módulos sem diretiva
  (mesmo motivo do `job-status.ts`). O primeiro tem os rótulos de sessão e o
  predicado `canBeSessionHead`; o segundo é a única tabela de rótulos de status
  e o mapeamento escolha de tela ↔ (`status`, `deposit_kept`). A chave de UI
  `ui_deposit_lost` nunca chega à action, a `events` nem ao banco.
- **Banco (3 migrations via MCP, de-para aprovado em chat, Decisão #038):**
  `add_job_sessions` cria `jobs.session_number`, `session_total` e
  `parent_job_id` (FK `jobs`, `ON DELETE RESTRICT`), 4 checks e o índice único
  parcial `jobs_session_unique (parent_job_id, session_number)`.
  `add_job_deposit` cria `jobs.deposit_amount` e `deposit_kept` com 2 checks.
  `fix_job_deposit_kept_null_amount` corrige o segundo check (ver "Corrigido na
  esteira"). Views e RPCs intactas. Snapshot `docs/db/schema.sql` regenerado por
  `npm run moas` no fechamento.

### Alterado

- As cópias de `STATUS_LABELS` no Funil, na ficha e no detalhe saem; todas as
  telas leem de `job-outcome.ts`.
- Novo job: "Estilo" foi para linha própria, abrindo o par "Preço orçado" +
  "Sinal".

### Validado

- **Banco, casos proibidos e permitidos em bloco com rollback por caso:**
  sessões 9 de 9 (sessão 0, pai igual a si, pai sem número, pai como sessão 1,
  total na filha, total menor que o número e duas "sessão 2" no mesmo pai
  bloqueiam; cabeça 1 de 2 + filha e sessão 3 com total em aberto passam);
  sinal 8 de 8 depois da correção. 84 jobs com as colunas novas nulas/falsas e
  `v_admin_cadastros` com as mesmas 96 linhas antes e depois.
- **Item 1 pela tela, com prova por SQL a cada passo:** correção real do job
  `01a1cb8a…` (sessão de 28/11 feita em 08/12): `scheduled_at` em 08/12 14h SP,
  1 entrada em `reschedules`, `executed_at` e status intactos, 1 evento com as
  duas datas, tela atualizada sem recarregar. Em pessoa de teste: remarcar +
  Executado + preço final num Salvar (3 campos, 1 evento, 1 entrada); editar só
  a descrição não toca em data nem histórico; pôr data em job sem data não gera
  entrada; as 3 chaves de backfill sobrevivem à remarcação.
- **Item 2 pela tela:** job criado sem o checkbox nasce com as 3 colunas nulas;
  sessão 2 de 3 ligada a ele promove a cabeça (1 de 3, evento `linked_session`
  com o id real da filha, uuid v7); "de 4" editado na filha grava na cabeça e a
  filha segue com `session_total` nulo; sessão 3 sem pai e sem total mostra
  "Sessão 3". Recusas com mensagem legível: sessão 2 duplicada, total menor que
  o número, desmarcar cabeça com filha, total da cabeça abaixo da maior filha.
  Bloco Projeto com as duas sessões e R$ 0,00 na sessão já paga.
- **Item 3 pela tela:** sinal de 100 na criação; "Sinal perdido" no Funil em um
  Salvar (cancelado, marca, `cancelled_at`, job sai da fila); sem valor dá erro
  na linha e no detalhe, nada gravado; reabrir zera a marca e mantém o valor;
  "Cancelado" comum não liga a marca; baixa com final 500 e sinal 100 deixa 500
  na tela; remarcar + sinal perdido no mesmo Salvar grava os dois (1 entrada em
  `reschedules`).
- **Regressão:** Funil (8 jobs reais na fila), Cadastros e Calendário abrem
  iguais; console sem erro. Pessoas de teste, jobs e eventos apagados ao fim;
  a única alteração de dado real é a correção do job `01a1cb8a…`.
- Codinho: typecheck e lint limpos nos arquivos tocados em cada item.

### Corrigido na esteira

- **Check que deixava passar NULL (erro do Claudinho, pego no próprio teste):**
  `jobs_deposit_kept_valid` comparava `deposit_amount > 0`; com o valor nulo o
  Postgres avalia o check como desconhecido e aceita. Sinal retido sem valor
  passava. Corrigido com `deposit_amount is not null and …` em migration
  própria e retestado.
- **Id do job novo gerado na aplicação (decisão do Codinho, revertida):** para o
  evento da cabeça citar a filha, o `createJob` gerava o id antes do insert. Os
  ids do projeto são uuid v7 do banco. Ajuste: o evento `linked_session` é
  gravado depois do insert da filha, com o id devolvido.
- **Furo da instrução tapado pelo Codinho:** a regra "total da cabeça ≥ maior
  filha" só existia no caminho com pai; ele estendeu para a edição da própria
  cabeça.
- **Leitura errada do caso real (Claudinho):** o primeiro de-para tratava um
  cliente de novembro como projeto de 3 etapas; a transcrição da reunião mostrou
  peça única + projeto de 2 sessões com a segunda já paga. Daí a regra de
  `final_price` 0 válido e visível.

### Comportamentos documentados (não são bugs)

- `executed_at` continua sendo a hora do clique. Em 54 dos 72 jobs executados o
  dia dele difere do dia de `scheduled_at`; outubro tem 37 jobs por
  `executed_at` e 15 por data da sessão (22 lançamentos históricos feitos em
  04/10). Quem responde "quando foi" é `scheduled_at` (Decisão #039).
- `at` de `reschedules` vem do relógio do servidor da aplicação; em localhost
  pode divergir de `updated_at` (50 s no teste).
- Job cancelado que é reaberto e executado mantém `cancelled_at` carimbado:
  carimbo é fato histórico, regra anterior a esta entrega.
- Ligar uma sessão escreve em duas linhas sem transação, cabeça primeiro. Se a
  segunda falhar sobra uma "sessão 1" sem filhas, que é estado válido
  (Decisão #040).
- Sinal de job executado é informativo: `final_price` já é o total pago.

### Pendências reconhecidas

- β rodado em localhost contra o banco de produção; falta o smoke pós-deploy.
- Duas recusas do servidor conferidas só por leitura de código, porque a tela
  não oferece o caminho: pai de outra pessoa e pai que já é filha.
- 390 px não conferido nesta rodada; altura da linha do Funil na troca
  "Preço final" → "Sinal" inconclusiva (o botão Salvar aparece no mesmo gesto).
- Ficha: job com sinal perdido mostra o orçado à direita do sinal (R$ 80 ao
  lado de R$ 300 no teste). Nada soma os dois, mas pode confundir.
- Remarcar é manual: não existe vínculo job ↔ `calendar_events`, então a data
  é redigitada. `source` do histórico já reserva o valor `'calendar'`.
- Dados reais sem backfill: 3 projetos multi-sessão hoje ligados só pelo texto
  da descrição e 2 jobs `confirmed` com sessão vencida ficam para o Julio
  ajustar pela tela.
- Receita mensal: a regra nova (mês pela data da sessão; sinais retidos em
  linha separada) ainda não foi aplicada na review; outubro e novembro precisam
  ser relidos.
- README "Status atual" e "Estrutura do repo" defasados; não tocados aqui.
- Herdadas: `npm run moas` não exporta comments de coluna (as 5 colunas novas
  têm comment no banco); 4 erros de ESLint fora do escopo, `CadastroForm` entre eles. As
  demais pendências da entrada de 23/08 não foram reavaliadas nesta rodada.

### Decisões relacionadas

- #039 (data da sessão e histórico de remarcação) · #040 (sessão X de Y: a
  sessão 1 é a cabeça) · #041 (sinal perdido é exibição, não status)

---

## 2026-12-11 — CRM: vale-presente, anamnese de piercing e revínculo da agenda (dez/2026, itens 4–5)

### A Lethicia entra no CRM pela mesma porta do Julio

Segunda rodada do dia, três frentes em paralelo na mesma árvore de trabalho
(sem branch; contrato de arquivos por frente em `docs/_instrucoes/dez2026/`).
Fecha o vale-presente de Natal e liga o piercing ao CRM: anamnese própria, job
nascendo classificado e agenda que reconhece o cliente mesmo quando ele se
cadastra depois do horário marcado. Código: 12 arquivos alterados (+1.260
−213) e 2 novos (173 linhas).

### Adicionado

- **Vale-presente (`job-vale.ts`, `createJob`/`updateJob`, Novo job, Funil,
  detalhe, ficha):** vale vendido e pago é job `confirmed` sem data, com
  `quoted_price` igual ao valor e quatro chaves em `extra_data` (`vale`,
  `vale_valor`, `vale_validade`, `vale_presenteado`). Grupo "Vales em aberto"
  no Funil, ordenado pela validade, com "vence em N dias" / "vence hoje" /
  "vencido há N dias". Ganhou data, o vale segue para "Aguardando sessão" com
  etiqueta. Os três campos são editáveis no detalhe, no mesmo Salvar. Valores
  sugeridos (300/500/800) e validade padrão (31/01/2027) são constantes de
  `job-vale.ts`: campanha nova troca só ali.
- **Anamnese por serviço (`/antes-da-sessao`):** tela "O que você vem fazer?"
  antes da abertura quando o link vem sem serviço; `?servico=piercing` ou
  `?servico=tattoo` pula a tela. Ramo de piercing na voz da Lethicia: 29 passos
  (sem "primeira tatuagem" e "estilos"), textos de `docs/copy_anamnese_piercing_v1.md`.
  Os dois ramos vivem lado a lado num mapa de copy no `AnamneseForm.tsx`. O ramo
  de tatuagem segue texto por texto igual ao anterior.
- **Termo de piercing congelado:** `docs/legal/consentimento_anamnese_piercing_v1.md`,
  versão `anamnese-piercing-v1-2026-12`, com `procedure`, `health` e `image`
  próprios e `lgpd`/`marketing` idênticos ao termo de tatuagem. `policy.ts`
  ganha a constante e a função que devolve a versão pelo serviço; a action
  reafirma a versão no servidor.
- **Job nasce classificado:** `service.ts` define os dois serviços e o artista
  padrão de cada um (`tattoo → julio`, `piercing → lethicia`). A action deriva
  o artista no servidor e envia `service_type` + `artist` à RPC.
- **Banco (1 migration via MCP, `submit_anamnese_service_type_artist`):** a RPC
  `submit_anamnese` lê `service_type` (ausente = `tattoo`; valor fora dos dois
  levanta `invalid_service_type`) e `artist` (ausente = `julio`, minúsculas),
  grava nas colunas do job e no payload de `form.anamnese_submitted`. Payload
  antigo se comporta como antes. Permissões da função inalteradas. Snapshot
  `docs/db/schema.sql` regenerado por `npm run moas` no fechamento.
- **Revínculo da agenda (`sync.ts`, passe `relinkOrphans`):** ao fim de cada
  sincronização, eventos do espelho sem pessoa, confirmados, com descrição e
  dentro da janela são reavaliados pela MESMA regra de telefone. Escrita com
  `person_id is null` no WHERE (vínculo manual vence). Falha do passe não
  derruba o sync. `SyncCounts` ganha `revinculados`.
- **`docs/_instrucoes/dez2026/`:** orquestração e especificação por frente,
  com o contrato de dados de cada entrega. É o de-para desta rodada
  (Decisão #038).

### Alterado

- `updateJob` passa a montar um `extra_data` único por update: remarcar e
  editar o vale no mesmo Salvar não se apagam. Regra dos `reschedules` igual.
- Ficha: job com sinal perdido mostra "—" à direita (fecha a pendência da
  entrada anterior).
- `docs/contrato_dados_calendario_tags_flag_haus.md` §8: emenda registrando o
  passe de revínculo (Decisão #044).
- `getAnamneseProfileByPhone` devolve a versão do termo da última resposta de
  imagem.

### Validado

- **Banco:** RPC com 4 casos em bloco com rollback (payload antigo →
  tattoo/julio; piercing + lethicia; serviço inválido recusado; piercing sem
  artista → julio).
- **Frente A pela tela, com SQL a cada passo:** vale de 500 com as quatro
  chaves e evento `created.vale`; "Vales em aberto" com "vence em 51 dias";
  compradora como `agendar`; sem presenteado e valor 0 recusados; job comum
  sem nenhuma chave `vale*`; validade vencida mostra "vencido há 10 dias";
  remarcar + editar vale no mesmo Salvar gravou os dois (1 entrada em
  `reschedules`, 1 evento); baixa com final 650 e `vale_valor` intacto; sinal
  perdido com "—" na ficha.
- **Frente B pela tela:** tela de escolha sem parâmetro; piercing percorrido
  inteiro e enviado (job `piercing`/`lethicia`/`quoted`, `acquisition_source`
  gravado, 5 aceites em `anamnese-piercing-v1-2026-12`, evento com serviço e
  artista); tatuagem percorrida inteira e enviada (31 passos, job
  `tattoo`/`julio`, 5 aceites em `anamnese-v1-2026-07`); pessoa com "sim" de
  imagem no termo de tatuagem é perguntada de novo no piercing; menor de 18 no
  piercing cai no bloqueio com o texto dela e zero escrita; erro de campo vazio
  do passo 4 com texto de piercing. Conferência por script: 23 de 24 frases do
  termo de piercing e 21 de 23 do termo de tatuagem presentes literais no
  formulário; as demais são linhas com resposta interpolada.
- **Frente C em sincronização incremental real:** 4 eventos plantados no
  espelho. O de um telefone vinculou (`match_source='phone'`); dois telefones,
  cancelado e fora da janela ficaram intocados.
- **Regressão:** itens 1 a 3 funcionando; Funil, Cadastros e Calendário iguais
  para os jobs reais. Dados de teste apagados (3 pessoas, 4 jobs, 9 eventos,
  10 aceites, 2 anamneses, 4 eventos de agenda).
- Codinho: typecheck do projeto e lint dos arquivos tocados limpos, rodados uma
  vez pelo gerente depois que as três frentes devolveram.

### Corrigido na esteira

- **Telas finais do piercing assinadas "— Julio" (pego no β):** sucesso e
  bloqueio de menor caíam no padrão do `TerminalScreen`. Passam a usar a
  assinatura do serviço. Bloqueio conferido na tela; sucesso conferido por
  código (mesma variável).
- **Erro do passo 4 sem texto de piercing (falha do copy do Claudinho):** a
  mensagem de campo vazio citava regiões de tatuagem. Linha acrescentada ao
  copy e aplicada.
- **Critério 6 da frente C mal definido (Claudinho):** o dry-run da rota exige
  modo cheio, em que o passe de revínculo nunca aparece isolado. Substituído
  pela validação com eventos plantados; a rota do cron não mudou.
- **Dado real corrigido por SQL:** 1 job de 15/12 estava como `piercing`/`julio`
  por clique errado na criação; voltou a `tattoo`, com evento `admin.job_updated`
  de origem `admin_mcp`. O detalhe do job não tem campo de tipo, então a tela
  não permitia a correção.
- **Efeito real do revínculo no β:** 1 evento do Julio de 06/11, com telefone
  na descrição e órfão desde novembro, foi vinculado na primeira sincronização
  com o passe novo.

### Comportamentos documentados (não são bugs)

- A RPC não deduz artista pelo serviço: piercing sem `artist` nasce `julio`.
  Quem garante o par é a action.
- No ramo de piercing, `lgpd` e `marketing` também gravam a versão de piercing
  quando são coletados ali; o texto é o mesmo do termo de tatuagem.
- Trocar de serviço no meio do formulário zera os aceites de procedimento,
  saúde e LGPD: o texto aceito era o do outro serviço.
- "Sim" de imagem dado no termo de tatuagem não vale para piercing (aquele
  texto prometia foto sem rosto).
- O vale fica na pessoa que comprou. A receita dele conta no mês da sessão
  (Decisão #039), não no mês em que o dinheiro entrou.
- A anamnese nunca teve uso real em produção até aqui: existia 1 envio, de
  teste, de agosto. A base veio do `/cadastro`.

### Pendências reconhecidas

- β em localhost contra o banco de produção; falta o smoke pós-deploy,
  incluindo o link `?servico=piercing` no ar.
- Leitura do termo de piercing pela Lethicia não registrada.
- Adoção: em novembro, 0 de 22 sessões dela tinham telefone na descrição do
  evento. Sem esse hábito e sem ela mandar o link da anamnese, nada se liga.
- Baixa de job de piercing: a Lethicia não tem acesso ao admin. Até a leitura
  automática do relatório mensal dela (a especificar com o primeiro relatório
  real, de dezembro), o Julio dá baixa pela tela.
- Vale vencido sem uso: só exibição; regra a decidir em fevereiro.
- Não exercitados: recusa de `vale` em job comum (só existe no servidor);
  segunda sincronização seguida; 390 px.
- `revinculados` não aparece no aviso do "Sincronizar agora".
- Detalhe do job sem campo de tipo de serviço e artista: correção de
  classificação hoje exige SQL.
- Dados do Google na tela do CRM (item 6b): adiado, via API.
- Advisor do Supabase, anteriores a esta rodada: 7 funções sem `search_path`
  fixo (inclui a `submit_anamnese` recriada), `unaccent` em `public`, proteção
  de senha vazada desligada.
- Herdadas da entrada anterior e ainda vivas: receita mensal na regra nova;
  README defasado; `moas` sem comments de coluna; 4 erros de ESLint fora do
  escopo.

### Decisões relacionadas

- #042 (vale-presente) · #043 (anamnese por serviço e termo de piercing) ·
  #044 (revínculo de eventos órfãos)

---
