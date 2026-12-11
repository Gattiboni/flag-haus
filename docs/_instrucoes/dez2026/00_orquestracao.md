**NÃO COMMITAR — o commit é feito no final pelo usuário.**

# Orquestração: CRM dez/2026, rodada 2 (três frentes em paralelo)

Você é o gerente. Dispare **três subagentes em paralelo, um por frente**, e
consolide. Cada subagente recebe o arquivo da sua frente e as regras comuns
abaixo.

| Frente | Entrega | Especificação |
|---|---|---|
| A | Vale-presente | `frente_A_vale_presente.md` |
| B | Anamnese de piercing | `frente_B_anamnese_piercing.md` |
| C | Revínculo de eventos da agenda | `frente_C_revinculo_agenda.md` |

## Como paralelizar sem branch

As três frentes trabalham **na mesma árvore de trabalho, no `main`, sem branch,
sem worktree, sem stash e sem commit**. Isso só é seguro porque nenhuma frente
compartilha arquivo com outra. A tabela abaixo é o contrato.

| Frente | Arquivos que PODE escrever |
|---|---|
| A | `src/lib/domain/job-vale.ts` (novo) · `src/app/actions/admin-jobs.ts` · `src/app/admin/(protected)/page.tsx` · `src/app/admin/(protected)/QueueTable.tsx` · `src/app/admin/(protected)/jobs/[id]/page.tsx` · `src/app/admin/(protected)/jobs/[id]/JobDetail.tsx` · `src/app/admin/(protected)/people/[id]/NewJob.tsx` · `src/app/admin/(protected)/people/[id]/page.tsx` |
| B | `src/lib/domain/service.ts` (novo) · `src/lib/legal/policy.ts` · `src/app/actions/anamnese.ts` · `src/app/(anamnese)/antes-da-sessao/page.tsx` · `src/app/(anamnese)/antes-da-sessao/AnamneseForm.tsx` |
| C | `src/lib/google/sync.ts` |

Regras de convivência:

1. Subagente só escreve nos arquivos da própria linha. Precisou de arquivo de
   outra frente ou de arquivo fora da tabela: **para e reporta a você**. Você
   decide se sequencia ou se devolve pro Alan.
2. Qualquer arquivo pode ser LIDO por qualquer frente.
3. Subagente **não roda typecheck, lint nem build**: no meio da rodada os
   arquivos das outras frentes estão pela metade e o resultado mente. Quem roda
   é você, uma vez, depois que as três devolverem (typecheck + lint nos arquivos
   tocados). Erro encontrado volta pra frente dona do arquivo.
4. **Ninguém roda `npm run build`.** O dev server do Alan fica de pé pro β.
5. Banco: zero. Nenhuma migration, nenhum SQL, nenhuma chamada de MCP de banco.
   O que precisava de banco já foi aplicado (ver frente B).
6. Sem dependência nova no `package.json`. Sem infraestrutura de teste.
7. Não regredir os itens 1 a 3 já commitados (`38ec441`): data da sessão e
   `reschedules`, sessão X de Y, sinal perdido.
8. `docs/` é só leitura nesta rodada, inclusive `docs/legal/`.
9. Se o repo divergir das especificações, segue o repo e avisa.

## O que você devolve ao Alan

Um relatório só, com uma seção por frente: o que entrou, decisões tomadas para
conferência, pendências. No topo: resultado do typecheck e do lint consolidados
e a lista final de arquivos alterados e criados (tem que bater com a tabela).

Extras são bem-vindos se sinalizados com plano de reversão.
