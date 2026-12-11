# Frente B — Anamnese de piercing (item 5c/5d)

## Contexto

O `/antes-da-sessao` hoje fala só de tatuagem e sempre cria o job como
`tattoo` / `julio`. A Lethicia (body piercer) precisa mandar o mesmo formulário
aos clientes dela, com texto e termo de piercing, e o job tem que nascer
`piercing` / `lethicia`. É o que permite medir a campanha de Piercing: a pessoa
entra com `acquisition_source` e o job já classificado.

**Não é formulário novo.** É o mesmo wizard com uma tela de escolha no começo e
um ramo de texto.

**Fontes (leitura obrigatória, não editar):**

- `docs/copy_anamnese_piercing_v1.md`: texto de cada tela que muda.
- `docs/legal/consentimento_anamnese_piercing_v1.md`: termos CONGELADOS. O texto
  dos steps 14, 15, 16, 17 e 27 no ramo de piercing é cópia byte a byte daqui.
- `docs/legal/consentimento_anamnese_v1.md`: termo de tatuagem, intocado.

**Banco (já aplicado em 11/12/2026, migration
`submit_anamnese_service_type_artist`; só leitura pra você):** a RPC
`submit_anamnese` aceita duas chaves novas no payload.

| Chave | Regra |
|---|---|
| `service_type` | opcional; ausente ou vazia = `'tattoo'`; fora de `tattoo`/`piercing` levanta `invalid_service_type` |
| `artist` | opcional; ausente ou vazia = `'julio'`; gravado em minúsculas |

A RPC grava as duas em `jobs.service_type` / `jobs.artist` e no payload do
evento `form.anamnese_submitted`. Payload sem as chaves se comporta como antes.
Atenção: a RPC NÃO deduz artista pelo serviço. Piercing sem `artist` nasce
`julio`. Quem garante o par é a action (B3).

## Decisões já tomadas (não reabrir)

- Parâmetro do link: `?servico=piercing` ou `?servico=tattoo`. Valor ausente ou
  inválido = serviço indefinido, mostra a tela de escolha.
- Versão do termo de piercing: `anamnese-piercing-v1-2026-12`.
- O ramo de tatuagem fica **idêntico ao de hoje, texto por texto**. O termo v1
  é prova jurídica; mudar uma vírgula nele é violação.
- Nenhum campo novo em `clinical_records` nem chave nova em `extra_data`.
- Canal de dados (LGPD) é o WhatsApp da Flag Haus, como está no termo. O número
  da Lethicia aparece só onde o copy manda (tela de sucesso).

## Entregáveis

### B1. `src/lib/domain/service.ts` (novo)

Fonte única, sem diretiva: os dois serviços (`tattoo`, `piercing`), o artista
padrão de cada um (`tattoo → julio`, `piercing → lethicia`) e o parser do
parâmetro `servico` (string qualquer → serviço ou `null`). Ponto de extensão
nomeado: guest por link (`?artista=`) NÃO é implementado agora.

Não importe nem altere o `SERVICE_TYPES` literal de `admin-jobs.ts`; aquele
arquivo é da frente A.

### B2. `src/lib/legal/policy.ts`

Nova constante `POLICY_VERSION_ANAMNESE_PIERCING = 'anamnese-piercing-v1-2026-12'`
e uma função que devolve a versão pelo serviço. `POLICY_VERSION_ANAMNESE` e
`POLICY_VERSION_CADASTRO` não mudam.

### B3. `src/app/actions/anamnese.ts`

- `anamnesePayloadSchema` ganha `service_type` (enum dos dois serviços,
  obrigatório vindo do form).
- `submitAnamnese`: o `artist` é derivado NO SERVIDOR pelo mapa do B1, nunca
  vem do client. A `policy_version` reafirmada em cada consent passa a ser a do
  serviço (B2). Envia `service_type` e `artist` à RPC.
- `RPC_EXCEPTIONS`: acrescentar `invalid_service_type`. A mensagem de
  `minor_not_allowed` passa a depender do serviço (texto de piercing no copy).
- `getAnamneseProfileByPhone`: o perfil ganha a `policy_version` da última
  resposta de imagem (a query de `consents` passa a trazer a coluna). É o que o
  form usa para decidir confirmar ou perguntar de novo (ver B5).
- Continua valendo: nunca logar payload.

### B4. `src/app/(anamnese)/antes-da-sessao/page.tsx`

Lê `searchParams.servico`, passa pelo parser do B1 e entrega ao form como
serviço inicial (ou `null`).

### B5. `src/app/(anamnese)/antes-da-sessao/AnamneseForm.tsx`

- **Tela de escolha** antes da abertura, só quando o serviço inicial é `null`.
  Não conta como step numerado e não entra na barra de progresso do ramo.
  Voltar a partir da abertura retorna a ela apenas se ela foi mostrada.
- **Ramo de piercing:** aplica o copy do documento em cada tela listada lá. O
  que não está listado fica igual.
- **Steps pulados no piercing:** 23 e 28. Não aparecem, não gravam
  `is_first_tattoo` nem `interests`, e a contagem de progresso reflete isso.
- **Consentimentos do piercing:** textos do termo congelado. `lgpd` e
  `marketing` seguem as regras de pular/confirmar de hoje.
- **Imagem no piercing:** só mostra como "você disse SIM/NÃO, continua
  valendo?" se a última resposta da pessoa foi dada na versão de piercing. Em
  qualquer outro caso pergunta como primeira vez.
- O payload leva `service_type`. Nada de `artist` no client.
- Organização do texto: os dois ramos lado a lado e legíveis (um mapa de copy
  por serviço, por exemplo). A forma é sua; o requisito é que alguém consiga
  conferir o ramo de piercing contra o documento sem caçar condicional espalhado.

## Limites desta frente

Não tocar em `/cadastro`, `submit_cadastro`, GTM, site institucional ou página
da Lethicia. Não criar rota nova. Nenhum texto de consentimento escrito de
cabeça: sempre copiado do arquivo congelado.

## Critério de aceite (β, rodado pelo Claudinho na tela + SQL)

1. `/antes-da-sessao` sem parâmetro mostra a tela de escolha. Escolher
   Tatuagem leva ao fluxo de hoje.
2. **Ramo de tatuagem intacto:** percorrido inteiro, todos os textos iguais aos
   de antes; job nasce `tattoo` / `julio`; consents com `anamnese-v1-2026-07`.
3. `/antes-da-sessao?servico=piercing` pula a escolha e abre na voz da
   Lethicia.
4. Ramo de piercing percorrido inteiro: cada tela bate com
   `docs/copy_anamnese_piercing_v1.md`; steps 23 e 28 não aparecem.
5. Os cinco textos de consentimento do ramo de piercing batem byte a byte com
   o termo congelado.
6. Envio de piercing: job `piercing` / `lethicia` / `quoted`, com
   `body_region`; `clinical_records` preenchido; consents com
   `anamnese-piercing-v1-2026-12`; evento com `service_type` e `artist`;
   pessoa com `acquisition_source`.
7. Pessoa que já disse "sim" à imagem no termo de tatuagem e entra pelo
   piercing: a pergunta aparece como primeira vez.
8. Menor de 18 no ramo de piercing: tela de bloqueio com o texto de piercing,
   nenhuma escrita.
9. `?servico=qualquercoisa` se comporta como sem parâmetro.
10. Reenvio da mesma instância: `duplicate: true`, zero escrita nova.
