# Frente A — Vale-presente (item 4)

## Contexto

Vale-presente de Natal: R$ 300 / 500 / 800, válido até 31/01/2027. O Julio
vende, recebe e manda um PDF pelo WhatsApp. Hoje um vale pago não tem onde morar
no CRM.

**Decisões já tomadas (não reabrir):**

- Vale vendido e pago é um **job `confirmed` com `scheduled_at` nulo**. Zero
  status novo, zero coluna nova, zero migration.
- Dados do vale em `jobs.extra_data`, com estas quatro chaves exatas:

| Chave | Tipo | Regra |
|---|---|---|
| `vale` | boolean | sempre `true` quando presente; ausente = job comum |
| `vale_valor` | number | > 0 |
| `vale_validade` | string `YYYY-MM-DD` | data civil, sem fuso |
| `vale_presenteado` | string | nome de quem vai usar; 1 a 120 caracteres |

- O job fica na pessoa que **comprou**. O presenteado é só o nome.
- `quoted_price` nasce igual a `vale_valor`. `final_price` segue sendo o total
  pago, preenchido na baixa.
- "Vale em aberto" = `status='confirmed'` + `extra_data.vale=true` +
  `scheduled_at` nulo. Ganhou data, segue o fluxo normal de job confirmado.
- `deposit_amount` / `deposit_kept` não são usados para vale (Decisão #041).

**Estado do mundo:** `v_person_operational_status` já devolve `agendar` para
`confirmed` sem data. Toda escrita de `extra_data` preserva as chaves existentes
(`submission_id`, `created_by`, `backfill*`, `reschedules`).

## Entregáveis

### A1. `src/lib/domain/job-vale.ts` (novo)

Fonte única, sem diretiva, do contrato do vale.

- Constantes: valores sugeridos `[300, 500, 800]` e validade padrão
  `'2027-01-31'`. A campanha muda todo ano; a troca tem que ser só aqui.
- Leitor defensivo: `(extra_data)` → `{ valor, validade, presenteado } | null`.
  `null` se `vale` não for `true` ou se algum campo estiver malformado. Nunca
  lança.
- Predicado "vale em aberto": `(status, scheduled_at, extra_data)` → boolean.
- Situação da validade a partir de hoje em São Paulo (`spToday()` de
  `admin/_ui/format.ts`): `{ vencido, dias }`. Aritmética sobre a chave
  `YYYY-MM-DD`, sem `Date` com fuso.
- Comentário de cabeçalho: por que vale mora em `extra_data` e não em coluna
  (produto sazonal, poucas linhas; promover quando virar consulta frequente).

### A2. `src/app/actions/admin-jobs.ts`

**`createJob`:** campo opcional
`vale: { valor: number > 0, validade: 'YYYY-MM-DD', presenteado: string }`.

- Com `vale`: job nasce `confirmed`, `confirmed_at` e `quoted_at` carimbados,
  `quoted_price = valor`, `scheduled_at` nulo, `extra_data` com as quatro
  chaves. `scheduledAt`, `sessionAgreed`, `quotedPrice`, `depositAmount` e
  `session` junto com `vale` são recusados: `invalid`, "Vale-presente não leva
  data, sinal nem sessão na criação."
- Sem `vale`: comportamento atual, sem mudança.
- Auditoria: `job.created_manual` ganha `created.vale`.

**`updateJob`:** campo opcional `vale: { valor?, validade?, presenteado? }`, só
em job que já é vale (senão `invalid`: "Este job não é um vale-presente.").
Merge nas chaves do `extra_data` no mesmo UPDATE, com a guarda por `updated_at`
que já existe para `reschedules`. `changed` / `from` só com as chaves alteradas.
Alterar `vale_valor` não mexe em `quoted_price` nem `final_price`. Não existe
caminho para transformar job comum em vale nem para remover a marca.

Não mexer: `scheduledAt` / `reschedules`, `session`, sinal, carimbos de status.

### A3. Novo job (`people/[id]/NewJob.tsx`)

- Checkbox "Vale-presente", depois de "Mais de uma sessão".
- Marcado: "Valor do vale" (três sugestões como escolha rápida + campo livre),
  "Para quem é" (obrigatório) e "Válido até" (`type="date"`, validade padrão).
- Marcado: somem "Preço orçado", "Sinal", "Data da sessão", "Sessão já
  combinada" e os controles de sessão. Helper: "Vale pago entra como confirmado,
  sem data. Quando o presenteado marcar, é só pôr a data no job."

### A4. Funil (`admin/(protected)/page.tsx`, `QueueTable.tsx`)

- Grupo novo **"Vales em aberto"**, entre "Aguardando resposta" e "Aguardando
  sessão". Recebe os jobs do predicado; eles saem de "Aguardando sessão".
- Linha: presenteado, valor, validade com "vence em N dias" ou "vencido há N
  dias" em destaque (variante existente; precisou de nova, reporta).
- Ordem: validade mais próxima primeiro.
- Vale com data aparece em "Aguardando sessão" com a etiqueta "Vale".
- "N jobs na fila" inclui o grupo novo. Sem edição inline dos campos do vale.

### A5. Detalhe (`jobs/[id]/page.tsx`, `JobDetail.tsx`)

Bloco "Vale-presente" com os três campos editáveis, no mesmo Salvar e no padrão
baseline / `dirty`. Situação da validade ao lado do campo. Pôr a data da sessão
(campo do item 1) é o que tira o vale de "em aberto".

### A6. Ficha (`people/[id]/page.tsx`)

- Etiqueta "Vale" com valor e presenteado nas listas de jobs.
- **Ajuste herdado do item 3:** em job com sinal perdido, o valor à direita da
  linha vira "—" em vez do orçado.

## Limites desta frente

Vale não é status nem opção do seletor de Status. Não gerar PDF, não enviar
WhatsApp. Nenhuma regra automática para vale vencido: só exibição. 390 px: valor
e validade lado a lado, "Para quem é" em linha própria.

## Critério de aceite (β, rodado pelo Claudinho na tela + SQL)

1. Vale de 500 para "Fulana": `confirmed`, sem data, `quoted_price` 500,
   carimbos, quatro chaves exatas, evento com `created.vale`.
2. Aparece em "Vales em aberto" com "vence em N dias"; fora de "Aguardando
   sessão".
3. Compradora com status operacional "agendar" em Cadastros.
4. Pôr data no detalhe: sai de "Vales em aberto", entra em "Aguardando sessão"
   com etiqueta. Nenhuma entrada em `reschedules`.
5. Editar presenteado e validade (data passada): só as chaves alteradas mudam;
   sem data de sessão, a linha mostra "vencido há N dias".
6. Baixa com final 650: `final_price` 650, `vale_valor` 500, nada soma os dois.
7. Recusas: `vale` em job comum; valor 0; sem presenteado.
8. Job comum nasce sem nenhuma chave `vale*`.
9. Sinal perdido mostra "—" à direita na ficha.
10. Itens 1 a 3 funcionando; Funil, Cadastros e Calendário iguais pros jobs
    reais.
