// Compara a classificacao que o BOT escreve no funil de teste contra o que esta no funil PRINCIPAL.
//
// POR QUE ISSO EXISTE. O bot escreve no pipeline 10404 ("ZZ Teste Bot (ignorar)") de PROPOSITO,
// para nao bagunçar o 10303 ("Funil de Vendas") enquanto o resultado nao e satisfatorio; quando
// estiver, o funil do bot vira o principal. Nesse arranjo **negocio duplicado entre os dois funis
// nao e defeito: e o PAR DE COMPARACAO** que permite perguntar se a classificacao esta saindo certa.
// Nada aqui trata duplicidade como sujeira, e nada aqui apaga, mescla ou move negocio nenhum.
//
// A PERGUNTA QUE ELE RESPONDE: para cada cliente que existe nos DOIS funis, o negocio que o bot criou
// bate com o do funil principal — area do direito, advogado responsavel, tipo de consulta, origem,
// captacao, etapa e status?
//
//   node analisar-funis-paridade.js                    (janela padrao: le a cauda ate 2026-07-01)
//   node analisar-funis-paridade.js --desde=2026-01-01 (janela maior)
//
// NAO EXISTE FLAG --aplicar NESTE ARQUIVO, DE PROPOSITO. O que garante zero escrita nao e revisao de
// codigo: e o interceptor de metodo abaixo, que LANCA em qualquer requisicao que nao seja GET. Como
// `require('axios')` devolve sempre a mesma instancia, a trava vale tambem para o codigo reusado de
// dentro do index.js. test-analise-funis.js verifica que ela dispara — garantia que ninguem checa
// nao e garantia.
//
// LIMITE DECLARADO DO PAREAMENTO POR TELEFONE: a listagem de /deals traz `contacts: [{id}]` e mais
// nada, entao telefone exige um GET por contato. Varrer todos os contatos do funil principal
// custaria mais que a analise inteira, entao o telefone e buscado so para os
// contatos do funil do BOT e para os candidatos que os outros dois sinais ja levantaram. Ou seja:
// telefone CONFIRMA e enriquece par, mas nao descobre par do zero. Esta limitacao sai impressa no
// relatorio — medicao com limite escondido e pior que nenhuma.
require('dotenv').config();

const path = require('path');
const fs = require('fs');
const os = require('os');

// Tudo isto precisa vir ANTES do require('./index.js'), que le env no carregamento.
process.env.WORKER_MODE = '1';
process.env.DB_PATH = path.join(os.tmpdir(), `analise-funis-${process.pid}.db`);
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;

const axios = require('axios');

// ================================================================================================
// TRAVA DE ESCRITA + RITMO (respeita o rate limit da API do Moskit)
// ================================================================================================
const PISO_MS = Number(process.env.ANALISE_PISO_MS) || 300;
const MAX_TENTATIVAS_429 = 5;
const RITMO = {
  requisicoes: 0,
  http_429: 0,
  min_remaining_second: null,
  min_remaining_minute: null,
  ultimo_remaining_second: null,
  ultimo_remaining_minute: null,
  ultimo_reset_segundo: null,
};

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let ultimaRequisicaoEm = 0;

function numeroDeHeader(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function registrarHeaders(headers) {
  if (!headers) return;
  const rs = numeroDeHeader(headers['x-ratelimit-remaining-second']);
  const rm = numeroDeHeader(headers['x-ratelimit-remaining-minute']);
  const reset = numeroDeHeader(headers['ratelimit-reset']);
  if (rs !== null) {
    RITMO.ultimo_remaining_second = rs;
    if (RITMO.min_remaining_second === null || rs < RITMO.min_remaining_second) RITMO.min_remaining_second = rs;
  }
  if (rm !== null) {
    RITMO.ultimo_remaining_minute = rm;
    if (RITMO.min_remaining_minute === null || rm < RITMO.min_remaining_minute) RITMO.min_remaining_minute = rm;
  }
  if (reset !== null) RITMO.ultimo_reset_segundo = reset;
}

async function aguardarVez() {
  const desdeUltima = Date.now() - ultimaRequisicaoEm;
  if (desdeUltima < PISO_MS) await dormir(PISO_MS - desdeUltima);
  if (RITMO.ultimo_remaining_second !== null && RITMO.ultimo_remaining_second <= 1) {
    await dormir((RITMO.ultimo_reset_segundo || 1) * 1000 + 100);
    RITMO.ultimo_remaining_second = null;
  }
  if (RITMO.ultimo_remaining_minute !== null && RITMO.ultimo_remaining_minute <= 10) {
    const restoDoMinuto = (60 - new Date().getSeconds()) * 1000 + 200;
    console.log(`   ⏸️ cota do minuto quase no fim (${RITMO.ultimo_remaining_minute}) — pausando ~${Math.round(restoDoMinuto / 1000)}s`);
    await dormir(restoDoMinuto);
    RITMO.ultimo_remaining_minute = null;
  }
  ultimaRequisicaoEm = Date.now();
}

axios.interceptors.request.use(async (config) => {
  const metodo = String(config.method || 'get').toLowerCase();
  if (metodo !== 'get') {
    // A garantia REAL de zero escrita: nao depende de alguem reler o codigo procurando `.post(`.
    throw new Error(
      `TRAVA DE ESCRITA: ${metodo.toUpperCase()} ${config.baseURL || ''}${config.url} bloqueado — analisar-funis-paridade.js e somente leitura`
    );
  }
  await aguardarVez();
  RITMO.requisicoes += 1;
  return config;
});

// 429 -> backoff 1/2/4/8/16s retentando a MESMA pagina. Avancar o cursor num 429 pularia 10
// registros em silencio, e um relatorio que perde 10 negocios sem avisar e pior que um que nao roda.
async function retentar429(config) {
  RITMO.http_429 += 1;
  const tentativa = (config.__tentativas429 || 0) + 1;
  if (tentativa > MAX_TENTATIVAS_429) throw new Error(`HTTP 429 persistente depois de ${MAX_TENTATIVAS_429} tentativas em ${config.url}`);
  config.__tentativas429 = tentativa;
  const espera = 1000 * 2 ** (tentativa - 1);
  console.log(`   ⏳ HTTP 429 — tentativa ${tentativa}/${MAX_TENTATIVAS_429}, aguardando ${espera / 1000}s e repetindo A MESMA pagina`);
  await dormir(espera);
  return axios(config);
}

axios.interceptors.response.use(
  (res) => {
    registrarHeaders(res.headers);
    // O codigo reusado do index.js usa `validateStatus: (s) => s < 500`, entao um 429 chega aqui pelo
    // caminho de SUCESSO. Tratar so no handler de erro deixaria o 429 passar como resposta vazia.
    if (res.status === 429) return retentar429(res.config);
    return res;
  },
  (erro) => {
    if (erro.response) {
      registrarHeaders(erro.response.headers);
      if (erro.response.status === 429) return retentar429(erro.config);
    }
    throw erro;
  }
);

// Depois dos interceptores, nunca antes.
const MOSKIT_IDS = require('./src/moskit-ids');
const dup = require('./src/duplicidade');
const { mesmoTelefone } = require('./src/telefone');
const { escreverCsv } = require('./src/csv');
const { camposPendentes, ehAssuntoNeutro } = require('./index.js');

const MOSKIT_BASE = process.env.MOSKIT_BASE || 'https://api.moskitcrm.com/v2';
const apiHeaders = { apikey: process.env.MOSKIT_API_KEY, 'Content-Type': 'application/json' };

const argDesde = (process.argv.find((a) => a.startsWith('--desde=')) || '').split('=')[1];
const DESDE = argDesde || '2026-07-01';

// Negocios `[COPIA]` (clones de teste) ficam FORA DA AMOSTRA. Nao sao lead de verdade chegando pelo
// WhatsApp: sao uma conversa ja conhecida reproduzida por script, entao "o bot classificou igual" ali
// mede a reproducao, nao o atendimento, e infla a concordancia de forma otimista. `--com-clones`
// traz de volta.
const COM_CLONES = process.argv.includes('--com-clones');

const RAIZ = process.env.ANALISE_FUNIS_DIR || 'auditoria-funis';
const DIR = path.join(RAIZ, new Date().toISOString().replace(/[:.]/g, '-'));

async function get(rota, params) {
  const res = await axios.get(`${MOSKIT_BASE}${rota}`, { params, headers: apiHeaders, validateStatus: (s) => s < 500 });
  if (res.status < 200 || res.status >= 300) throw new Error(`GET ${rota} devolveu HTTP ${res.status}`);
  return res.data;
}

// ================================================================================================
// FASE 0 — funis e estagios, DERIVADOS da conta
//
// O mapa `stage -> pipeline` nunca e escrito a mao aqui. src/moskit-ids.js so conhece o funil
// principal, e copiar os ids do funil do bot para ca criaria mais uma copia — exatamente o que aquele
// arquivo existe para impedir. Pipeline fixo no codigo tambem envelhece em silencio: uma auditoria
// passa a olhar um funil que o bot nao usa mais e a resposta continua parecendo normal.
// ================================================================================================
async function lerStages() {
  const todos = [];
  const vistos = new Set();
  for (let start = 0; start < 500; start += 10) {
    const pagina = await get('/stages', { start });
    if (!Array.isArray(pagina) || !pagina.length) break;
    const novos = pagina.filter((s) => s && s.id != null && !vistos.has(s.id));
    // Paginacao ignorada em silencio releria a mesma pagina para sempre — erro ALTO. E ler so a
    // primeira pagina de /stages (paginas de 10) faria estagio EXISTENTE parecer inexistente.
    if (!novos.length) throw new Error(`GET /stages?start=${start} nao trouxe estagio novo — paginacao ignorada`);
    for (const s of novos) { vistos.add(s.id); todos.push(s); }
    if (pagina.length < 10) break;
  }
  return todos;
}

function acharPipelines(pipelines) {
  const porNome = (frag) => pipelines.find((p) => MOSKIT_IDS.normalizarChave(p.name).includes(frag));
  const principal = porNome('funil de vendas');
  const bot = porNome('teste bot');
  if (!principal) throw new Error('funil principal ("Funil de Vendas") nao encontrado em GET /pipelines');
  if (!bot) throw new Error('funil do bot ("ZZ Teste Bot") nao encontrado em GET /pipelines');
  return { principal, bot };
}

// ================================================================================================
// FASE A — a CAUDA de /deals
//
// `?start=` e offset em ordem ASC, entao o recente esta no FIM. Varrer a conta inteira custa centenas
// de requisicoes; ler so a cauda ate cobrir a janela custa uma fracao disso. Uma sondagem grosseira acha o fim,
// e a partir dele o script anda para tras em blocos ate a data pedida.
// ================================================================================================
async function sondarFim() {
  let ultimoNaoVazio = 0;
  for (let start = 0; start < 20000; start += 500) {
    const pagina = await get('/deals', { start });
    if (!Array.isArray(pagina) || !pagina.length) break;
    ultimoNaoVazio = start;
    if (pagina.length < 10) break;
  }
  return ultimoNaoVazio;
}

async function lerBloco(de, ate, acc, vistos) {
  for (let start = de; start < ate; start += 10) {
    if (start < 0) continue;
    const pagina = await get('/deals', { start });
    if (!Array.isArray(pagina) || !pagina.length) return false;
    const novos = pagina.filter((d) => d && d.id != null && !vistos.has(d.id));
    if (!novos.length && pagina.length === 10) {
      throw new Error(`GET /deals?start=${start} nao trouxe negocio novo — paginacao ignorada`);
    }
    for (const d of novos) { vistos.add(d.id); acc.push(d); }
    if (pagina.length < 10) return false; // ultima pagina
  }
  return true;
}

const dataDe = (d) => String(d.dateCreated || '').slice(0, 10);

async function lerCauda() {
  const base = await sondarFim();
  const acc = [];
  const vistos = new Set();
  // Do ponto sondado ate o fim de verdade.
  await lerBloco(base, base + 1000, acc, vistos);
  // E para tras, em blocos, ate cobrir a janela.
  const BLOCO = 300;
  let topo = base;
  while (topo > 0) {
    const datas = acc.map(dataDe).filter(Boolean).sort();
    if (datas.length && datas[0] <= DESDE) break;
    const de = Math.max(0, topo - BLOCO);
    await lerBloco(de, topo, acc, vistos);
    topo = de;
  }
  return acc;
}

// ================================================================================================
// Decodificacao dos campos personalizados — rotulo vem de src/moskit-ids.js, nunca inventado
// ================================================================================================
const inverter = (tabela) => {
  const m = {};
  for (const [k, v] of Object.entries(tabela)) m[v] = k;
  return m;
};
const CAMPOS = [
  { chave: 'area_direito', rotulo: 'area do direito', cf: MOSKIT_IDS.CF.AREA_DIREITO, mapa: inverter(MOSKIT_IDS.AREA_DIREITO) },
  { chave: 'advogado_responsavel', rotulo: 'advogado responsavel', cf: MOSKIT_IDS.CF.RESPONSAVEL, mapa: inverter(MOSKIT_IDS.RESPONSAVEL_PROCESSO) },
  { chave: 'tipo_consulta', rotulo: 'tipo de consulta', cf: MOSKIT_IDS.CF.TIPO_CONSULTA, mapa: inverter(MOSKIT_IDS.TIPO_CONSULTA) },
  { chave: 'origem', rotulo: 'origem', cf: MOSKIT_IDS.CF.ORIGEM, mapa: inverter(MOSKIT_IDS.ORIGEM) },
  { chave: 'captacao', rotulo: 'captacao', cf: MOSKIT_IDS.CF.CAPTACAO, mapa: inverter(MOSKIT_IDS.CAPTACAO) },
];

function valorCampo(deal, campo) {
  const c = (deal.entityCustomFields || []).find((x) => x.id === campo.cf);
  if (!c) return null;
  const opcao = Array.isArray(c.options) && c.options.length ? c.options[0] : null;
  if (opcao == null) return c.value ? String(c.value) : null;
  // Id fora da lista conhecida sai como `id:NNN`, nunca como nome inventado.
  return campo.mapa[opcao] || `id:${opcao}`;
}

function decodificar(deal) {
  const out = {};
  for (const campo of CAMPOS) out[campo.chave] = valorCampo(deal, campo);
  return out;
}

// ================================================================================================
// PAREAMENTO
// ================================================================================================
const SEM_COPIA = (nome) => String(nome || '').replace(/^\s*\[COPIA\]\s*/i, '');
const ehCopia = (nome) => /^\s*\[COPIA\]/i.test(String(nome || ''));

// A parte do CASO do nome do negocio. `extrairNomeCaso` corta no primeiro " - "; quando nao ha (nome
// digitado sem espaco antes do traco, como "Fulano- Revisão contratual") sobra o nome inteiro, que e o
// melhor que da para comparar sem inventar regra nova.
function casoDe(nome) {
  const { casoParte } = dup.extrairNomeCaso(SEM_COPIA(nome));
  return casoParte || SEM_COPIA(nome);
}

function nomeDe(nome) {
  const { nomeParte } = dup.extrairNomeCaso(SEM_COPIA(nome));
  return nomeParte || SEM_COPIA(nome);
}

// A PESSOA bate? Sem esta conferencia o pareamento por nome casa gente DIFERENTE que compartilha o
// vocabulario do CASO ("Fulana Silva - Cobrança indevida" x "Beltrano Souza - Cobrança indevida"), e o
// par falso entra na taxa de concordancia como se o bot tivesse errado a area de um caso que nem e do
// mesmo cliente.
//
// Compara so a PARTE DO NOME, e nao `classificarParNomeCaso` de src/duplicidade.js — que era a
// tentacao obvia e erra aqui. Aquela funcao mede similaridade sobre os tokens do nome
// INTEIRO ("nao confia em qual lado do traco tem a pessoa"), o que e certo para a pergunta DELA
// ("isto e negocio duplicado?", onde o caso coincide e ajuda a identificar) e errado para a daqui
// ("e a mesma pessoa, mesmo que o caso seja outro?"). Usando-a, os tokens do caso diluem o nome e
// pares de mesma pessoa com casos diferentes seriam REJEITADOS ("Fulana Souza Lima - Pensão" x
// "Fulana Souza - Guarda" fica abaixo do limiar, sendo a mesma pessoa). Pergunta diferente, regra
// propria, com teste proprio.
//
// Contato/telefone iguais provam a pessoa por conta propria e dispensam a conferencia textual.
function mesmaPessoa(normA, normB, sinais) {
  if (sinais.has('mesmo_contato') || sinais.has('mesmo_telefone')) return true;
  const sim = similaridadeDoNome(normA, normB);
  return sim >= dup.LIMIARES_PADRAO.nome;
}

// Containment sobre os tokens da PARTE DO NOME: quanto do nome mais curto aparece no mais longo.
// Containment e nao Jaccard porque o escritorio grava o mesmo cliente com nome completo num funil e
// abreviado no outro ("Beltrano Lima Souza" x "Beltrano Souza") — Jaccard puniria isso.
function similaridadeDoNome(normA, normB) {
  const tokensA = dup.tokensDoTexto(nomeDe(normA.nomeParte || normA.name));
  const tokensB = dup.tokensDoTexto(nomeDe(normB.nomeParte || normB.name));
  return dup.similaridadeContainment(tokensA, tokensB);
}

// MESMO_CASO x CASO_DIFERENTE, decidido ANTES de comparar qualquer campo. Sem esta separacao, o mesmo
// cliente com DOIS assuntos entraria na taxa de
// concordancia como "o bot errou a area", que e acusacao falsa: sao casos diferentes, e classificacao
// diferente e o comportamento CORRETO.
//
// Isto NAO usa o `categoria` de classificarParNomeCaso de proposito: la, contato igual ja implica
// "mesmo caso", porque a pergunta daquele modulo e "isto e negocio duplicado?". Aqui a pergunta e
// outra — "e o mesmo CASO, entao a classificacao deveria bater?" — e cliente que volta com assunto
// novo (mesmo contato, primeiro "Revisão de aluguel" e depois "Acidente de trânsito") e exatamente o
// contraexemplo.
function relacaoDoPar(a, b) {
  if (ehCopia(a.name) || ehCopia(b.name)) return 'MESMO_CASO'; // clone: mesmo caso por construcao
  const sim = dup.similaridadeContainment(dup.tokensDoTexto(casoDe(a.name)), dup.tokensDoTexto(casoDe(b.name)));
  return sim >= dup.LIMIARES_PADRAO.caso ? 'MESMO_CASO' : 'CASO_DIFERENTE';
}

function montarPares(doBot, doPrincipal, telefonePorContato) {
  const pares = new Map(); // "idBot_idPrincipal" -> { bot, principal, sinais:Set }
  const registrar = (bot, principal, sinal) => {
    const chave = `${bot.id}_${principal.id}`;
    if (!pares.has(chave)) pares.set(chave, { bot, principal, sinais: new Set() });
    pares.get(chave).sinais.add(sinal);
  };

  const contatoDe = (d) => (Array.isArray(d.contacts) && d.contacts.length ? d.contacts[0].id : null);

  // Normalizacao UMA vez, compartilhada pelo sinal 3 e pela conferencia de pessoa. `tokensEspecificos`
  // (o filtro tipo IDF) so existe depois de aplicarFrequenciaTokens, e classificarParNomeCaso depende
  // dele — normalizar duas vezes com universos diferentes daria pesos diferentes ao mesmo token.
  const universo = [...doBot, ...doPrincipal];
  const norm = universo.map((d) => dup.normalizarDeal({ ...d, name: SEM_COPIA(d.name) }));
  dup.aplicarFrequenciaTokens(norm);
  const normPorId = new Map(norm.map((n) => [n.id, n]));

  // Sinal 1 — mesma ficha de contato.
  const porContato = new Map();
  for (const d of doPrincipal) {
    const c = contatoDe(d);
    if (c == null) continue;
    if (!porContato.has(c)) porContato.set(c, []);
    porContato.get(c).push(d);
  }
  for (const b of doBot) {
    const c = contatoDe(b);
    if (c != null && porContato.has(c)) for (const p of porContato.get(c)) registrar(b, p, 'mesmo_contato');
  }

  // Sinal 2 — mesmo telefone, por mesmoTelefone (sufixo de 8 digitos). Nunca comparacao de string
  // inteira: o mesmo numero com e sem DDI e o jeito classico de nascer contato duplicado no CRM.
  for (const b of doBot) {
    const telB = telefonePorContato.get(contatoDe(b));
    if (!telB) continue;
    for (const p of doPrincipal) {
      const telP = telefonePorContato.get(contatoDe(p));
      if (telP && mesmoTelefone(telB, telP)) registrar(b, p, 'mesmo_telefone');
    }
  }

  // Sinal 3 — nome parecido, pela regra ja calibrada de src/duplicidade.js (filtro tipo IDF: token
  // que aparece em muitos negocios, como "mensalidade" ou sobrenome comum, nao vale como sinal sozinho).
  // ATENCAO: aplicarFrequenciaTokens MUTA a lista e devolve {deals, freq, docFreqMax} — passar o
  // retorno direto para montarParesCandidatos quebra com "deals.forEach is not a function".
  const candidatos = dup.montarParesCandidatos(norm);
  const idsBot = new Set(doBot.map((d) => d.id));
  const porId = new Map(universo.map((d) => [d.id, d]));
  for (const [i, j] of candidatos) {
    const a = norm[i];
    const b = norm[j];
    const aBot = idsBot.has(a.id);
    const bBot = idsBot.has(b.id);
    if (aBot === bBot) continue; // par tem que cruzar os dois funis
    registrar(porId.get(aBot ? a.id : b.id), porId.get(aBot ? b.id : a.id), 'nome_parecido');
  }

  // Conferencia de PESSOA em todo par, venha de que sinal vier. E o que impede duas pessoas
  // diferentes com o mesmo tipo de caso ("Cobrança indevida") de virar par.
  const validos = [];
  for (const par of pares.values()) {
    const nb = normPorId.get(par.bot.id);
    const np = normPorId.get(par.principal.id);
    if (nb && np && !mesmaPessoa(nb, np, par.sinais)) continue;
    validos.push(par);
  }
  return validos;
}

// ================================================================================================
// MAIN
// ================================================================================================
async function main() {
  console.log('\n📊 Paridade entre o funil do BOT e o funil PRINCIPAL — SOMENTE LEITURA');
  console.log(`   janela: negocios criados a partir de ${DESDE}`);
  if (!process.env.MOSKIT_API_KEY) throw new Error('MOSKIT_API_KEY ausente no .env');

  console.log('\n📋 Fase 0 — funis e estagios (derivados da conta, nunca escritos a mao)');
  const pipelines = await get('/pipelines');
  const { principal, bot } = acharPipelines(pipelines);
  const stages = await lerStages();
  console.log(`   ${pipelines.length} funil(is), ${stages.length} estagio(s)`);
  console.log(`   principal: ${principal.id} "${principal.name}"  ·  bot: ${bot.id} "${bot.name}"`);

  const stagePorId = new Map(stages.map((s) => [s.id, s]));
  const pipelineDoDeal = (d) => {
    const s = stagePorId.get(d.stage && d.stage.id);
    return s && s.pipeline ? s.pipeline.id : null;
  };

  // --- 00 paridade de etapas ---
  const doPrincipalStages = stages.filter((s) => s.pipeline && s.pipeline.id === principal.id).sort((a, b) => a.priority - b.priority);
  const doBotStages = stages.filter((s) => s.pipeline && s.pipeline.id === bot.id).sort((a, b) => a.priority - b.priority);
  const prioridades = [...new Set([...doPrincipalStages, ...doBotStages].map((s) => s.priority))].sort((a, b) => a - b);
  const linhasEtapas = prioridades.map((prio) => {
    const p = doPrincipalStages.find((s) => s.priority === prio);
    const b = doBotStages.find((s) => s.priority === prio);
    let veredito = 'SEM_PAR';
    if (p && b) {
      if (p.name === b.name) veredito = 'IDENTICA';
      else if (MOSKIT_IDS.normalizarChave(p.name) === MOSKIT_IDS.normalizarChave(b.name)) veredito = 'SO_ACENTO';
      else veredito = 'NOME_DIFERENTE';
    }
    return {
      prioridade: prio,
      principal_id: p ? p.id : '',
      principal_nome: p ? p.name : '',
      bot_id: b ? b.id : '',
      bot_nome: b ? b.name : '',
      veredito,
    };
  });

  console.log('\n📥 Fase A — cauda de /deals');
  const todos = await lerCauda();
  const datas = todos.map(dataDe).filter(Boolean).sort();
  const maisAntiga = datas[0];
  console.log(`   ${todos.length} negocio(s) lidos · mais antigo ${maisAntiga} · mais recente ${datas[datas.length - 1]}`);
  if (!maisAntiga || maisAntiga > DESDE) {
    // Janela nao coberta = relatorio que mente por baixo, sem avisar.
    console.log(`   ⚠️ ATENCAO: a leitura nao alcancou ${DESDE} (parou em ${maisAntiga}). Os numeros abaixo estao INCOMPLETOS.`);
  }

  const naJanela = (d) => dataDe(d) >= DESDE;
  const doBotTodos = todos.filter((d) => pipelineDoDeal(d) === bot.id);
  const clonesIgnorados = COM_CLONES ? [] : doBotTodos.filter((d) => ehCopia(d.name));
  const doBot = COM_CLONES ? doBotTodos : doBotTodos.filter((d) => !ehCopia(d.name));
  const doPrincipal = todos.filter((d) => pipelineDoDeal(d) === principal.id);
  // Dito em voz alta, nunca descontado em silencio: quem le o numero tem de saber de que amostra ele saiu.
  if (clonesIgnorados.length) {
    console.log(`   ${clonesIgnorados.length} clone(s) [COPIA] FORA da amostra (--com-clones inclui): ${clonesIgnorados.map((d) => d.id).join(', ')}`);
  }
  console.log(`   funil do bot: ${doBot.length} · funil principal: ${doPrincipal.length}`);
  console.log(`   criados desde ${DESDE} — bot: ${doBot.filter(naJanela).length} · principal: ${doPrincipal.filter(naJanela).length}`);

  // --- telefones (so do que da para pagar: contatos do bot + candidatos do principal) ---
  console.log('\n☎️  Fase B — telefone dos contatos (so bot + candidatos; ver limite no cabecalho)');
  const contatoDe = (d) => (Array.isArray(d.contacts) && d.contacts.length ? d.contacts[0].id : null);
  const alvos = new Set();
  for (const d of doBot) if (contatoDe(d) != null) alvos.add(contatoDe(d));
  // Candidatos do principal: negocio que compartilha ao menos um token especifico com algum do bot.
  const universoNome = [...doBot, ...doPrincipal].map((d) => dup.normalizarDeal({ ...d, name: SEM_COPIA(d.name) }));
  dup.aplicarFrequenciaTokens(universoNome);
  const tokensBot = new Set();
  universoNome.slice(0, doBot.length).forEach((d) => (d.tokensEspecificos || []).forEach((t) => tokensBot.add(t)));
  universoNome.slice(doBot.length).forEach((d, i) => {
    if ((d.tokensEspecificos || []).some((t) => tokensBot.has(t))) {
      const c = contatoDe(doPrincipal[i]);
      if (c != null) alvos.add(c);
    }
  });
  const telefonePorContato = new Map();
  for (const id of alvos) {
    try {
      const c = await get(`/contacts/${id}`);
      const tel = (c && (c.phone || c.mobile || (Array.isArray(c.phones) && c.phones[0] && (c.phones[0].number || c.phones[0].phone)))) || null;
      if (tel) telefonePorContato.set(id, String(tel));
    } catch (e) {
      console.log(`   ⚠️ contato ${id}: ${e.message}`);
    }
  }
  console.log(`   ${telefonePorContato.size}/${alvos.size} contato(s) com telefone lido`);

  // --- pares ---
  console.log('\n🔗 Fase C — pareamento');
  const pares = montarPares(doBot, doPrincipal, telefonePorContato);
  console.log(`   ${pares.length} par(es) cruzando os dois funis`);

  const linhasPares = [];
  const concordancia = {}; // campo -> {copia:{iguais,total}, organico:{...}}
  for (const c of CAMPOS) concordancia[c.chave] = { COPIA: { iguais: 0, total: 0 }, ORGANICO: { iguais: 0, total: 0 } };

  for (const par of pares) {
    const b = par.bot;
    const p = par.principal;
    const tipoPar = ehCopia(b.name) || ehCopia(p.name) ? 'COPIA' : 'ORGANICO';
    const relacao = relacaoDoPar(b, p);
    const vb = decodificar(b);
    const vp = decodificar(p);
    const sb = stagePorId.get(b.stage && b.stage.id);
    const sp = stagePorId.get(p.stage && p.stage.id);

    const linha = {
      tipo_par: tipoPar,
      relacao,
      sinal: [...par.sinais].join('+'),
      // Fica no CSV para o par sustentado por UM unico token de nome (ex.: so "Fulano") poder ser
      // auditado a olho: e o ponto mais fraco do pareamento, e esconde-lo seria medicao com limite
      // escondido.
      nome_similaridade: similaridadeDoNome({ name: b.name }, { name: p.name }).toFixed(2),
      bot_id: b.id,
      bot_nome: b.name,
      bot_link: MOSKIT_IDS.linkDeal(b.id),
      bot_criado: dataDe(b),
      bot_status: b.status || '',
      bot_etapa: sb ? sb.name : '',
      bot_etapa_prioridade: sb ? sb.priority : '',
      principal_id: p.id,
      principal_nome: p.name,
      principal_link: MOSKIT_IDS.linkDeal(p.id),
      principal_criado: dataDe(p),
      principal_status: p.status || '',
      principal_etapa: sp ? sp.name : '',
      principal_etapa_prioridade: sp ? sp.priority : '',
      etapa_bate: sb && sp ? (sb.priority === sp.priority ? 'SIM' : 'NAO') : '',
      status_bate: b.status && p.status ? (b.status === p.status ? 'SIM' : 'NAO') : '',
    };

    for (const campo of CAMPOS) {
      const valB = vb[campo.chave];
      const valP = vp[campo.chave];
      let veredito;
      if (!valB && !valP) veredito = 'AMBOS_VAZIOS';
      else if (valB && !valP) veredito = 'SO_O_BOT_PREENCHEU';
      else if (!valB && valP) veredito = 'SO_O_PRINCIPAL_PREENCHEU';
      else veredito = valB === valP ? 'IGUAL' : 'DIVERGE';
      linha[`${campo.chave}__principal`] = valP || '';
      linha[`${campo.chave}__bot`] = valB || '';
      linha[`${campo.chave}__veredito`] = veredito;
      // So MESMO_CASO entra na taxa: comparar campo de casos diferentes nao mede o bot, mede o acaso.
      if (relacao === 'MESMO_CASO' && valB && valP) {
        concordancia[campo.chave][tipoPar].total += 1;
        if (valB === valP) concordancia[campo.chave][tipoPar].iguais += 1;
      }
    }
    linhasPares.push(linha);
  }

  // --- qualidade do funil do bot ---
  // Reusa as funcoes do proprio bot (camposPendentes, ehAssuntoNeutro), nunca uma copia da regra: a
  // mesma pergunta ("falta campo obrigatorio neste negocio?") nao pode ter duas respostas conforme
  // qual caminho de codigo a examina.
  const idsPareados = new Set(pares.map((x) => x.bot.id));
  const linhasQualidade = doBot.map((d) => {
    const v = decodificar(d);
    const assunto = casoDe(d.name);
    const pendentes = camposPendentes({
      assunto,
      origem: v.origem,
      tipo_consulta: v.tipo_consulta,
      area_direito: v.area_direito,
      advogado_responsavel: v.advogado_responsavel,
    });
    const s = stagePorId.get(d.stage && d.stage.id);
    return {
      id: d.id,
      link: MOSKIT_IDS.linkDeal(d.id),
      nome: d.name,
      criado: dataDe(d),
      origin: d.origin || '',
      status: d.status || '',
      etapa: s ? s.name : '',
      tem_par_no_principal: idsPareados.has(d.id) ? 'SIM' : 'NAO',
      assunto_generico: ehAssuntoNeutro(assunto) ? 'SIM' : 'NAO',
      campos_pendentes: pendentes.join(' | '),
      qtd_campos_pendentes: pendentes.length,
      area_direito: v.area_direito || '',
      advogado_responsavel: v.advogado_responsavel || '',
      tipo_consulta: v.tipo_consulta || '',
      origem: v.origem || '',
      captacao: v.captacao || '',
    };
  });

  const linhasSoNoBot = linhasQualidade.filter((l) => l.tem_par_no_principal === 'NAO');

  // --- escrita ---
  fs.mkdirSync(DIR, { recursive: true });
  escreverCsv(path.join(DIR, '00-paridade-etapas.csv'), linhasEtapas);
  escreverCsv(path.join(DIR, '01-pares.csv'), linhasPares);
  escreverCsv(path.join(DIR, '02-so-no-funil-do-bot.csv'), linhasSoNoBot);
  escreverCsv(path.join(DIR, '03-qualidade-do-funil-do-bot.csv'), linhasQualidade);

  // ---------------------------------------------------------------------------------------------
  // Terminal — a resposta direta de "as classificacoes estao indo certo?"
  // ---------------------------------------------------------------------------------------------
  console.log('\n══════════════════════════════════════════════════════════════');
  console.log('ETAPAS');
  for (const l of linhasEtapas) {
    console.log(`  prio ${String(l.prioridade).padStart(2)} | ${l.veredito.padEnd(14)} | ${String(l.principal_nome).padEnd(48)} | ${l.bot_nome}`);
  }

  console.log(`\nCONCORDANCIA DA CLASSIFICACAO (so pares MESMO_CASO, so onde os DOIS lados tem valor${COM_CLONES ? '' : ', clones fora'})`);
  const pct = (o) => (o.total ? `${o.iguais}/${o.total} (${Math.round((o.iguais / o.total) * 100)}%)` : '—');
  for (const campo of CAMPOS) {
    const c = concordancia[campo.chave];
    const colunaClones = COM_CLONES ? `clones: ${pct(c.COPIA).padEnd(14)} ` : '';
    console.log(`  ${campo.rotulo.padEnd(22)} ${colunaClones}${COM_CLONES ? 'organicos: ' : ''}${pct(c.ORGANICO)}`);
  }
  const mesmoCaso = linhasPares.filter((l) => l.relacao === 'MESMO_CASO');
  const casoDif = linhasPares.filter((l) => l.relacao === 'CASO_DIFERENTE');
  console.log(`\n  pares: ${linhasPares.length} (${mesmoCaso.length} MESMO_CASO, ${casoDif.length} CASO_DIFERENTE)`);
  if (casoDif.length) {
    console.log('  CASO_DIFERENTE = mesmo cliente, dois assuntos. NAO conta como erro de classificacao:');
    for (const l of casoDif) console.log(`    ${l.bot_id} "${l.bot_nome}"  <=>  ${l.principal_id} "${l.principal_nome}"`);
  }
  const etapaNao = mesmoCaso.filter((l) => l.etapa_bate === 'NAO').length;
  console.log(`  etapa diferente em ${etapaNao}/${mesmoCaso.length} dos pares de mesmo caso`);

  console.log('\nQUALIDADE DO FUNIL DO BOT');
  const comPendencia = linhasQualidade.filter((l) => l.qtd_campos_pendentes > 0);
  console.log(`  ${comPendencia.length}/${linhasQualidade.length} negocio(s) com campo obrigatorio pendente`);
  for (const l of comPendencia) console.log(`    ${l.id} "${l.nome}" -> ${l.campos_pendentes}`);
  console.log(`  ${linhasSoNoBot.length} negocio(s) do bot sem par no principal (nao e erro: lead que so o bot viu)`);

  console.log(`\n📁 ${DIR}`);
  console.log(`   ${RITMO.requisicoes} requisicao(oes), ${RITMO.http_429} HTTP 429`);
  console.log('   Telefone so foi buscado para os contatos do bot e candidatos — ver o limite declarado no cabecalho.');
  console.log('   NADA foi escrito no CRM: o interceptor do axios lanca em qualquer requisicao que nao seja GET.\n');
}

// Exportados para test-analise-funis.js. O que precisa de teste aqui nao e a rede: e a decisao
// MESMO_CASO x CASO_DIFERENTE, porque ela e a unica coisa entre "o bot classificou diferente" e "sao
// dois casos diferentes do mesmo cliente" — trocar uma pela outra produz acusacao falsa em massa e o
// relatorio continua parecendo perfeitamente normal.
module.exports = { SEM_COPIA, ehCopia, casoDe, nomeDe, relacaoDoPar, mesmaPessoa, similaridadeDoNome, valorCampo, decodificar, CAMPOS };

if (require.main === module) {
  main().catch((e) => {
    console.error('\n❌', e.message);
    process.exit(1);
  });
}
