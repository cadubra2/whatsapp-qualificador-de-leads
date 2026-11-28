// Diretorio temporario dos testes.
//
// Antes cada teste usava mkdtempSync e apagava no fim — mas no Windows o better-sqlite3 mantem o
// arquivo .db travado enquanto o processo vive (index.js nunca fecha a conexao dele), entao o rmSync
// falhava em silencio e cada rodada deixava uma pasta nova em %TEMP%.
//
// Agora o nome e FIXO por teste e a limpeza acontece na ENTRADA, quando nenhum processo segura mais o
// arquivo. Uma sobra nunca vira duas.

const fs = require('fs');
const os = require('os');
const path = require('path');

const RAIZ = path.join(os.tmpdir(), 'qualificador-testes');

function dirTemporario(nome) {
  const dir = path.join(RAIZ, nome);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Fixa os 7 MOSKIT_STAGE_* do processo de teste nos IDs canonicos de src/moskit-ids.js.
//
// POR QUE ISTO EXISTE: as assercoes de estagio dos testes tem o ID escrito a mao
// (`stage: { id: 400101 }` como "ainda em agendamento", `400103` como "ja avancou"), e
// MOSKIT_STAGE_MAP aceita override por env var. Sem fixar nada, a suite leria o .env de QUEM RODA:
// verde numa maquina apontada para o funil principal e vermelha numa apontada para outro funil —
// porque `400103` deixaria de existir no mapa e a guarda de "deal ja avancado" nunca acionaria. O
// teste falharia sem que uma linha de codigo estivesse errada, e bloquearia qualquer deploy que
// dependa do `npm test`.
//
// `delete process.env.X` NAO serviria: o `require('dotenv').config()` do index.js preencheria a
// chave apagada a partir do .env. Tem de ser atribuicao explicita, e antes do require do index.js.
function fixarEstagiosDeTeste() {
  const { STAGE } = require('./src/moskit-ids');
  process.env.MOSKIT_STAGE_ID = String(STAGE.agendamento);
  process.env.MOSKIT_STAGE_CONSULTA_AGENDADA = String(STAGE.consulta_agendada);
  process.env.MOSKIT_STAGE_AGUARDANDO_CONDICAO = String(STAGE.aguardando_condicao);
  process.env.MOSKIT_STAGE_ELABORACAO_PROPOSTA = String(STAGE.elaboracao_proposta);
  process.env.MOSKIT_STAGE_NEGOCIACAO = String(STAGE.negociacao);
  process.env.MOSKIT_STAGE_ELABORACAO_CONTRATO = String(STAGE.elaboracao_contrato);
  process.env.MOSKIT_STAGE_CONTRATO_ENVIADO = String(STAGE.contrato_enviado);
}

// Credenciais OAuth FICTICIAS do Google, gravadas no diretorio temporario.
//
// index.js so monta o cliente do Google Calendar (e o da rotina de notas) se os dois JSON existirem
// no disco. Num clone limpo eles nao existem, entao o teste cria estes, com valores
// inventados: o cliente e montado, mas toda chamada cai no dublê de google.calendar do proprio teste
// — nenhuma requisicao sai para o Google.
function credenciaisGoogleFicticias() {
  const dir = path.join(RAIZ, 'google-ficticio');
  fs.mkdirSync(dir, { recursive: true });
  const cliente = path.join(dir, 'google-oauth-client.json');
  const token = path.join(dir, 'google-oauth-token.json');
  fs.writeFileSync(cliente, JSON.stringify({
    installed: { client_id: 'cliente-ficticio.apps.googleusercontent.com', client_secret: 'segredo-ficticio', redirect_uris: ['http://localhost'] },
  }));
  fs.writeFileSync(token, JSON.stringify({ access_token: 'token-ficticio', refresh_token: 'refresh-ficticio', expiry_date: 4102444800000 }));
  process.env.GOOGLE_OAUTH_CLIENT_JSON = cliente;
  process.env.GOOGLE_OAUTH_TOKEN_JSON = token;
  process.env.GOOGLE_OAUTH_CLIENT_NOTAS_JSON = cliente;
  process.env.GOOGLE_OAUTH_TOKEN_NOTAS_JSON = token;
}

module.exports = { dirTemporario, RAIZ, fixarEstagiosDeTeste, credenciaisGoogleFicticias };
