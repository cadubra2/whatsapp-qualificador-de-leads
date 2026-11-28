# WhatsApp Qualificador de Leads

Bot de WhatsApp que lê a conversa do atendimento, usa IA para decidir se é um lead de verdade, gera um briefing para o advogado, cadastra o cliente no CRM e marca a consulta na agenda só quando cliente e equipe confirmam o mesmo horário.

> Versão de portfólio de um sistema desenvolvido para um escritório de advocacia. Todos os dados, nomes e números aqui são fictícios.

## O problema

O escritório recebe a maioria dos clientes novos pelo WhatsApp. A equipe atendia, e depois alguém precisava copiar tudo para o CRM: nome, área do direito, como o cliente chegou, qual advogado cuida do caso, se a consulta é paga, data e hora combinadas. Isso atrasava, gerava negócios duplicados, campos em branco e, o pior, consultas marcadas na agenda com horário que o cliente nunca confirmou.

## A solução

Um serviço Node.js que recebe as mensagens da API oficial do WhatsApp (via [Zernio](https://zernio.com)), espera o cliente parar de digitar e então:

- **Qualifica o lead** com a OpenAI: conversa genuína com intenção de contratar × spam, número errado, conversa interna da equipe ou cliente antigo só avisando que chegou.
- **Extrai os dados do atendimento** (nome, origem, área do direito, assunto, tipo de consulta, e-mail, horário combinado) e escreve um **briefing pré-consulta** estruturado (caso, objetivo, urgência, o que já tentou, pendências, documentos).
- **Identifica a origem do lead** (Instagram, site, indicação, tráfego pago etc.) e quem fez a captação.
- **Cadastra ou atualiza contato e negócio no CRM Moskit**, com deduplicação por telefone (com e sem DDI, com e sem o nono dígito) e por nome + caso.
- **Agenda no Google Calendar** (com link do Meet) e na agenda do CRM **só quando há dupla confirmação**: cliente e equipe aceitaram o mesmo horário.
- **Distingue reunião de retorno × consulta nova**: cliente que já foi atendido e volta com outro caso ganha um atendimento novo; a segunda reunião do mesmo caso não "move" a primeira na agenda.
- **Decide consulta paga × cortesia** de forma determinística, pela presença do bloco padrão de condições na conversa (impressão digital do template), e confere comprovantes de PIX com um modelo de visão.
- **Transcreve áudios** do cliente para que o caso contado por voz também entre na análise.
- **Leva as notas do Gemini** (Google Meet) para o negócio certo como nota com link, e gera o contrato no ZapSign quando a consulta é confirmada.
- **Avisa a equipe no Telegram** quando algo precisa de olho humano (horário sem confirmação, campo obrigatório faltando, falha de integração).

## Arquitetura

```mermaid
flowchart TD
    WA[Cliente no WhatsApp] -->|mensagem| Z[Zernio - API oficial]
    Z -->|POST /webhook + HMAC| W[Express: recebe e grava]
    W --> DB[(SQLite: conversas e checkpoints)]
    W -->|5 min sem mensagens| P[Pipeline de processamento]
    POLL[Polling de segurança a cada 3 min] --> DB
    P --> C{OpenAI: classificar}
    C -->|inviável| FIM[Nada vai para o CRM]
    C -->|lead| E[OpenAI: extrair dados + observações com citação]
    E --> V[Validação de evidências em código]
    V --> R[Regras determinísticas: área define advogado, paga x cortesia, origem]
    R --> CRM[Moskit: contato + negócio + briefing]
    V --> DC{Dupla confirmação de horário?}
    DC -->|sim| AG[Google Calendar + agenda do CRM]
    DC -->|não| T[Telegram: pendência para a equipe]
    P -. falha .-> F[Fila com retry e backoff - worker.js]
    F --> P
```

### Decisões técnicas importantes

- **A IA observa, o código decide.** O modelo não devolve "equipe confirmou: true". Ele devolve observações que **citam a mensagem** que as sustenta (`msg_idx` + trecho literal). O código confere se o trecho existe, se a mensagem é mesmo de quem a observação diz (o papel vem do campo `direction` do webhook, não do texto) e se o horário é plausível (formato, horário de atendimento, não é eco da data da mensagem, não está no passado). Observação que não se sustenta é descartada (`src/evidencia.js`).
- **Dupla confirmação antes de mexer na agenda.** Evento só é criado ou remarcado quando cliente **e** equipe aceitaram o mesmo horário (`src/agendamento.js`). Um horário que a equipe só propôs nunca vira compromisso.
- **Regras de negócio fora do prompt.** A área do caso define o advogado responsável por uma tabela em código, não pelo modelo. A busca de opções do CRM exige correspondência exata (com apelidos explícitos), e o que não casa fica vazio e gera aviso em vez de chute. Todos os IDs do CRM vivem numa fonte única (`src/moskit-ids.js`).
- **Humano no circuito e modo de ensaio.** Recursos novos nascem em *dry-run* (`FUNIL_DRY_RUN`, `NOTAS_REUNIAO_DRY_RUN`, `CLIENTE_RETORNO_DRY_RUN`...): o bot decide, registra uma nota e avisa, mas não altera nada até alguém ligar a escrita. Título de negócio renomeado à mão e campo corrigido pela equipe nunca são sobrescritos.
- **Segurança das entradas.** `POST /webhook` exige assinatura HMAC-SHA256 do Zernio (`X-Zernio-Signature`, comparação em tempo constante). Rotas administrativas exigem `X-Admin-Token` e ficam desligadas (503) sem ele. O download de anexos só envia credencial para o host do Zernio e recusa `file:`, `ftp:` e URLs inválidas. Números da equipe (`TEAM_PHONES`) nunca viram lead.
- **Idempotência e resiliência.** Mensagens são deduplicadas entre webhook e polling. Uma fila em disco com retry e backoff reprocessa conversas que falharam. O limite de requisições do CRM (6/s) é respeitado com pausas e tratamento de 429. Notas e eventos levam marcadores para não serem postados duas vezes.
- **Fuso horário explícito.** Toda data é tratada em hora do escritório (`America/Fortaleza`) e a suíte roda com `TZ=UTC`, o fuso do servidor, para que bug de fuso apareça no teste e não em produção.

### Estrutura

```
index.js                servidor Express, webhook, rotas administrativas e o pipeline
worker.js               consome a fila de reprocessamento (processo filho do servidor)
processar_pendentes.js  reprocessamento manual de conversas presas
analisar-funis-paridade.js  relatório somente leitura comparando a classificação do bot com a da equipe
autorizar-google*.js    geram o token OAuth do Google (Calendar e Gmail/Drive), uma vez
src/
  agendamento.js        apuração da dupla confirmação de horário
  evidencia.js          validação das observações da IA
  briefing.js           cabeçalho determinístico + narrativa da IA na nota pré-consulta
  bloco-condicoes.js    detecção do bloco de condições (paga x cortesia)
  cliente-retorno.js    cliente antigo com caso novo = novo atendimento
  reuniao-retorno.js    segunda reunião do mesmo caso x remarcação
  notas-reuniao.js      notas do Gemini (Meet) -> nota no negócio certo
  duplicidade.js        detecção de negócio duplicado por nome + caso
  telefone.js           normalização de telefone e números internos
  transcricao.js        transcrição de áudio (OpenAI)
  moskit-ids.js         fonte única dos IDs do CRM
  atividade-moskit.js   compromisso na agenda do CRM
  chatwoot.js, evolution.js, zapsign.js, fila.js, mensagens.js, csv.js
test-*.js               testes (ver abaixo)
```

## Stack

- **Node.js 22**, Express
- **OpenAI** (`gpt-4o-mini` para classificação e extração, modelo de visão para comprovantes, transcrição de áudio)
- **SQLite** (`better-sqlite3`) para conversas, checkpoints e espelho local de contatos
- **Moskit CRM** (API v2), **Google Calendar / Gmail / Drive** (`googleapis`, OAuth2), **Zernio** (WhatsApp Business API), **Telegram**, **ZapSign**, **Chatwoot** e **Evolution API** (opcionais)

## Como rodar

Pré-requisito: Node.js 22 ou mais novo.

```bash
npm install
cp .env.example .env
```

No `.env`, preencha pelo menos `OPENAI_API_KEY`, `MOSKIT_API_KEY`, `ZERNIO_API_KEY` e os IDs de estágio do seu funil (`MOSKIT_STAGE_*`). Os IDs de campos e opções do CRM ficam em `src/moskit-ids.js`; troque pelos da sua conta. Gere `ADMIN_TOKEN` e `WEBHOOK_SECRET` com:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Para a agenda, crie um cliente OAuth "Desktop app" no Google Cloud, salve como `google-oauth-client.json` e rode `node autorizar-google.js` uma vez (gera `google-oauth-token.json`; os dois arquivos ficam fora do git).

```bash
npm start
```

O servidor sobe na porta 3000. Para receber o webhook do Zernio, exponha a porta com um túnel: coloque o binário do ngrok em `ngrok/` (o bot o inicia sozinho) ou use outro túnel/domínio e defina `TUNEL_NGROK_ATIVO=false` e `PUBLIC_BASE_URL` no `.env`. Cadastre `https://<sua-url>/webhook` e o mesmo `WEBHOOK_SECRET` no painel do Zernio.

As integrações opcionais (Telegram, Chatwoot, Evolution, ZapSign, notas do Meet) ficam desligadas enquanto suas variáveis estiverem vazias. O `.env.example` documenta cada uma.

## Testes

```bash
npm test
```

A suíte é **determinística e não acessa a rede**: 27 arquivos e mais de 1.600 verificações, rodando com `TZ=UTC`. Axios, `https`, `googleapis` e a OpenAI são substituídos por dublês dentro de cada teste; o banco é um SQLite descartável em `%TEMP%`/`/tmp`; as credenciais do Google são arquivos fictícios gerados na hora. Ela roda num clone limpo, sem `.env`.

Há também testes que chamam a **OpenAI de verdade** para conferir a extração contra o modelo real. Eles ficam **desligados por padrão**, não fazem parte do `npm test` e só rodam com a flag explícita (custam créditos e precisam de `OPENAI_API_KEY` no `.env`):

```bash
npm run test:ia                 # cenários de dupla confirmação (com asserções)
npm run test:ia:classificacao   # inspeção manual da classificação (imprime, sem asserções)
```

Os scripts da versão original que escreviam em dados reais do CRM e da ZapSign não fazem parte desta versão.

## Resultados

O bot rodou em produção no atendimento do escritório, cadastrando e atualizando os negócios vindos do WhatsApp, gerando o briefing de cada consulta e marcando as consultas confirmadas na agenda. Os números de uso real não são publicados aqui.

## Autor

**Carlos Eduardo Brandão Benedito** — [github.com/cadubra2](https://github.com/cadubra2)

## Licença

[MIT](LICENSE)
