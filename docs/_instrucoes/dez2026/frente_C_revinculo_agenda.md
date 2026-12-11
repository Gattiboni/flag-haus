# Frente C — Revínculo de eventos da agenda

## Contexto

O espelho da agenda liga evento a pessoa pelo telefone na descrição (contrato
`docs/contrato_dados_calendario_tags_flag_haus.md` §9.1). Hoje o matcher roda
**só nos eventos que o Google devolveu naquela rodada** (`sync.ts`, passo 4).

Furo: se o evento chega com telefone mas a pessoa ainda não existe no CRM, ele
fica sem vínculo e nunca mais é reavaliado, porque o sync incremental não o
traz de novo. No fluxo de piercing isso é a regra: a Lethicia marca o horário
primeiro, o cliente preenche a anamnese depois.

## Entregável único: `src/lib/google/sync.ts`

Acrescentar um **passe de revínculo** ao final de cada rodada de sync.

**Alvo:** linhas de `calendar_events` da fonte sincronizada com `person_id`
nulo, `status='confirmed'`, `description` não nula, `starts_at` dentro da mesma
janela para trás do sync cheio (`FULL_WINDOW_BACK_DAYS`) em diante, e que NÃO
foram tocadas nesta rodada (essas o matcher normal já avaliou).

**Regra de match:** exatamente a do contrato §9.1, reusando as funções que o
arquivo já tem (`extractPhones`, `loadPeopleByPhone`). 1 telefone válido com
match único em pessoa ativa vincula; 0 telefones, telefone sem match ou 2+
telefones distintos não vincula.

**Escrita:** `person_id` + `match_source='phone'`, com `person_id is null` no
WHERE do update. Motivo: se o Julio vincular à mão entre a leitura e a escrita,
o manual vence (contrato §6). Nenhum outro campo é tocado.

**Demais regras:**

- `dryRun` cobre o passe: computa, não escreve.
- Respeitar o teto `CHUNK` nas consultas com `in(...)`.
- `SyncCounts` ganha `revinculados`. Campo aditivo: quem consome o resultado e
  não conhece o campo continua funcionando. Não alterar a UI para exibi-lo
  (os arquivos do calendário não são desta frente); se achar que vale exibir,
  reporta.
- Log no padrão `[calendar/sync]` com a contagem.
- Falha no passe de revínculo não pode derrubar o sync nem impedir a gravação
  do `sync_token`: registra erro e segue. O sync principal já terminou.
- Atualizar o comentário de cabeçalho do arquivo (regra 2) para citar o passe.

## Limites desta frente

Não mudar a regra de match, o parser de artista/categoria, a propriedade dos
campos nem a janela do sync. Não tocar em `calendar.ts`, na rota do cron nem
nos componentes do calendário. Vínculo manual nunca é sobrescrito.

## Critério de aceite (β, rodado pelo Claudinho)

1. Evento no espelho com telefone na descrição e `person_id` nulo, pessoa com
   esse telefone criada DEPOIS: rodar "Sincronizar agora" vincula
   (`match_source='phone'`) e o resultado traz `revinculados: 1`.
2. Evento com dois telefones distintos: continua sem vínculo.
3. Evento com vínculo manual: intocado.
4. Evento `cancelled` ou mais velho que a janela: intocado.
5. Segunda rodada seguida: `revinculados: 0`, nenhuma escrita.
6. Dry-run contra a agenda real: lista o que revincularia, não escreve.
