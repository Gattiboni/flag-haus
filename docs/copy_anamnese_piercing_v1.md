# Copy — `/antes-da-sessao`, fluxo de piercing (v1)

**Aprovado pelo Alan em 11/12/2026.** Voz: Lethicia, primeira pessoa.
Textos de consentimento (steps 14 a 17 e 27) NÃO estão aqui: a fonte é
`docs/legal/consentimento_anamnese_piercing_v1.md`, copiados byte a byte.

Regra: só está aqui o que muda. Step que não aparece fica idêntico ao do fluxo
de tatuagem. Os campos gravados são os mesmos; nenhuma pergunta cria campo novo.

## Tela nova: escolha do serviço

Aparece só quando o link vem sem `?servico=`. Fica ANTES da abertura.

- Título: **O que você vem fazer?**
- Apoio: As perguntas mudam um pouco de um pro outro.
- Opções: `Tatuagem` · `Piercing`

## Step 0 — Abertura

- Título: **Oi, aqui é a Lethicia, body piercer da Flag Haus.**
- Texto: Antes do dia, preciso confirmar algumas coisas com você: saúde, segurança e os seus dados. Leva uns 3 a 5 minutos.
- Assinatura: Lethicia

## Tela de bloqueio (menor de 18)

- Título: **Obrigado pela honestidade.**
- Texto: Eu não perfuro menores de 18, sem exceção.
- Texto: Quando você completar 18, eu vou estar aqui.

## Step 4 — Região do corpo

- Título: **Onde vai ser a perfuração?**
- Apoio: Só a região: orelha, nariz, boca, umbigo, mamilo. Se já souber o ponto exato (tragus, hélix, septo), melhor ainda. Preciso saber pra te perguntar certo sobre o local.
- Placeholder: `Ex.: hélix da orelha direita`
- Erro (campo vazio): Só a região: orelha, nariz, boca, umbigo…

## Step 5 — Alergias (só o apoio)

- Apoio: Pode ser a metal (níquel, bijuteria que irrita), látex, antisséptico, clorexidina, adesivo, antibiótico. Qualquer coisa que já te causou reação.

## Step 6 — Medicação (acrescenta um apoio)

- Apoio: Vale também remédio que você começou há pouco tempo, inclusive os de uso contínuo. Início recente pode pedir pra gente esperar um pouco.

## Step 8 — Pele no local

- Título: **Como está a pele em {região}?** (região vazia: "onde vai ser a perfuração")
- Apoio: Pergunto sobre queloide, cicatriz, machucado ou cirurgia recente, irritação, ou piercing antigo que deu problema naquele lugar. Qualquer coisa fora do normal na área.

## Step 10 — Saúde geral

- Título: **Tem alguma condição de saúde, infecção transmissível pelo sangue ou tratamento em curso que possa afetar cicatrização, sangramento ou risco de infecção?**
- Apoio: Entra aqui doença autoimune, anemia, hemofilia, cirurgia recente perto do local, ou se você está se recuperando de alguma doença ou internação.
- Apoio: Pode ser texto livre. Fica restrito a mim e à Flag Haus.

## Step 11 — Últimas 24 horas

- Título: **Nas 24 horas antes da perfuração, você pretende beber álcool ou usar alguma substância que afete a coagulação?**
- Apoio: Pergunto porque mexe com sangramento e com a cicatrização. E eu não atendo ninguém alcoolizado ou sob efeito de droga, pela sua segurança.
- Opções: iguais às do fluxo de tatuagem.

## Steps que o fluxo de piercing pula

- Step 23 (primeira tatuagem): não pergunta, não grava `is_first_tattoo`.
- Step 28 (estilos e temas): não pergunta, não grava `interests`.

## Step 29 — Motivação (opcional)

- Título: **O que te trouxe pra esse piercing?**
- Apoio: Pode ser uma fase, uma data, uma vontade antiga, um projeto de orelha que você vem montando. Pode ser nada disso e tá tudo bem. Se quiser contar, eu gosto de saber.

## Tela de sucesso

- Título: **Fechou.**
- Texto: Cadastro atualizado, saúde checada, combinações alinhadas.
- Texto: Agora eu sigo com a confirmação do seu horário e as orientações de cuidado, que chegam pelo WhatsApp.
- Texto: Qualquer coisa antes do dia, me chama no (11) 91195-1349.

## Mensagem de erro do servidor (menor de 18)

- Piercing: Só atendo maiores de 18, sem exceção.
