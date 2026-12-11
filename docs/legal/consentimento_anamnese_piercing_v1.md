# Consentimentos — Formulário `/antes-da-sessao`, fluxo de piercing

**Versão:** `anamnese-piercing-v1-2026-12`
**Vigente desde:** 2026-12-11
**Status:** ATIVO — CONGELADO

---

## Este documento é congelado

O valor `anamnese-piercing-v1-2026-12` é gravado em `consents.policy_version` a
cada consentimento coletado no fluxo de piercing. Ele é a **prova de qual texto
o titular leu e aceitou**.

**Não edite este arquivo.** Se qualquer texto abaixo precisar mudar, crie
`consentimento_anamnese_piercing_v2.md`, marque este como SUPERSEDIDO no
registro de versões e atualize a constante `POLICY_VERSION_ANAMNESE_PIERCING` em
`src/lib/legal/policy.ts`.

O fluxo de tatuagem continua regido por
[`consentimento_anamnese_v1.md`](consentimento_anamnese_v1.md), intocado.

---

## Contexto (por que os textos são assim)

- **Mesma estrutura jurídica do termo de tatuagem** (Decisão #025): body piercer
  não é profissional de saúde, então a base legal para dado de saúde é o
  consentimento específico e destacado (LGPD, Art. 11, I), em step separado.
- **Controlador é a Flag Haus.** A Lethicia atende dentro do estúdio e o
  registro mora no CRM dele. Por isso o canal para pedidos sobre dados é o
  WhatsApp institucional **(11) 97661-7569**, e o texto de saúde diz quem vê a
  informação (ela e o estúdio).
- **Foto.** O termo de tatuagem promete imagem sem rosto. Em piercing de orelha,
  nariz ou boca isso não se sustenta; o texto avisa que parte do rosto pode
  aparecer e cobre os perfis dela e os do estúdio. Consequência: um "sim" dado
  no termo de tatuagem NÃO vale para piercing.
- **Critérios de atendimento** vêm do áudio da Lethicia de 11/12/2026 (sem
  anestesia, tempo de cicatrização, água durante a cicatrização, recusa por
  anatomia).
- Aprovado pelo Alan em 11/12/2026. Leitura da Lethicia pendente de registro.

---

## `procedure` — Consentimento do procedimento

**Tipo:** `procedure` · **Escopo:** por sessão (grava `job_id`) · **Sempre coletado**

> **Uma confirmação importante.**
>
> Eu entendo e concordo que:
>
> - Estou pedindo essa perfuração por escolha minha, sem pressão de ninguém.
> - A perfuração é feita sem anestesia. É normal sentir dor na hora e ter inchaço e sensibilidade nos primeiros dias.
> - A cicatrização pode levar de alguns meses a mais de um ano, dependendo do local, e depende do cuidado que eu tiver em casa.
> - Existem riscos conhecidos: inflamação, infecção se o cuidado pós não for seguido, reação alérgica, queloide, rejeição ou migração da joia.
> - Enquanto cicatriza, preciso evitar mar, piscina, cachoeira, rio e sauna.
> - As informações de saúde que dei aqui são verdadeiras.
> - A Lethicia pode adaptar, adiar ou recusar a perfuração se a minha anatomia ou a minha saúde indicarem risco, pela segurança dos dois lados.
> - Vou receber e seguir as orientações de cuidado depois do procedimento.

**[ ] Confirmo todas essas combinações**

---

## `health` — Consentimento de dados de saúde

**Tipo:** `health` · **Escopo:** por sessão (grava `job_id`) · **Sempre coletado**
**Base legal:** LGPD, Art. 11, I

> **Uma autorização separada, e ela é específica.**
>
> As informações de saúde que você acabou de me dar (alergias, medicação, condição de pele e o que mais tiver aparecido aqui) são dados sensíveis. A lei trata elas de um jeito diferente, e eu também.
>
> Elas servem pra uma coisa só: decidir se dá pra perfurar com segurança, e como. Quem vê sou eu e a Flag Haus, o estúdio onde eu atendo e que guarda esse registro. Não vão pra lista de e-mail, não viram post, não vão pra lugar nenhum.
>
> Ficam guardadas porque a vigilância sanitária pede registro do procedimento. Você pode pedir acesso, correção ou apagamento quando quiser, e revogar essa autorização também, no WhatsApp da Flag Haus (11) 97661-7569.

**[ ] Autorizo o uso das minhas informações de saúde pra isso**

---

## `lgpd` — Consentimento geral de dados

**Tipo:** `lgpd` · **Escopo:** da pessoa (`job_id` null) · **Validade:** 12 meses
**Pula se:** consentiu há menos de 12 meses (em qualquer fluxo)

Texto idêntico ao de `anamnese-v1-2026-07`.

> **Sobre seus dados.**
>
> Seus dados ficam com a gente pra:
>
> - Fazer e registrar seu atendimento.
> - Cumprir o que a lei pede.
> - Manter seu cadastro atualizado e te avisar sobre próximas agendas e novidades — se você quiser, claro.
>
> Você pode pedir acesso, correção ou apagamento desses dados quando quiser, no WhatsApp (11) 97661-7569.

**[ ] Entendi e concordo**

---

## `image` — Autorização de imagem

**Tipo:** `image` · **Escopo:** da pessoa (`job_id` null) · **Sem validade**
**Mostra como confirmação só se** a última resposta da pessoa foi dada NESTA
versão (`anamnese-piercing-v1-2026-12`). Resposta dada em outra versão não vale:
pergunta como primeira vez.

**Primeira vez:**

> **Última coisa do consentimento, e essa é opcional.**
>
> Posso usar fotos do trabalho finalizado no Instagram, portfólio e site, meus e da Flag Haus?
>
> Sem nome e sem marcação. Em piercing de orelha, nariz ou boca, parte do rosto pode aparecer na foto.

**[Sim, pode usar] [Prefiro que não]**

**Já respondeu nesta versão:**

> **Autorização de imagem: você disse [SIM/NÃO]. Continua valendo?**

**[Confirmar] [Mudar]**

---

## `marketing` — Opt-in de comunicação

**Tipo:** `marketing` · **Escopo:** da pessoa (`job_id` null) · **Sem validade**
**Pula se:** já respondeu; nesse caso mostra como confirmação.

Texto idêntico ao de `anamnese-v1-2026-07`.

> **Posso te avisar quando abrir agenda nova, flash drops, ou alguma novidade do estúdio?**
>
> Você pode mudar isso a qualquer momento.

**[Sim, pode] [Prefiro não]**

---

## Registro de versões

| Versão | Vigência | Status | Nota |
|---|---|---|---|
| `anamnese-piercing-v1-2026-12` | 2026-12-11 → | **ATIVO** | Primeira versão do fluxo de piercing. Procedimento, saúde e imagem com texto próprio; `lgpd` e `marketing` idênticos ao termo de tatuagem. Canal de dados: WhatsApp Flag Haus (11) 97661-7569. |
