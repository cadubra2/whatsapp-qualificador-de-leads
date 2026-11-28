// FONTE UNICA dos identificadores do Moskit.
//
// Tabelas de ID copiadas em varios arquivos divergem: basta uma copia mapear 'direito empresarial'
// para o ID de "outros" e todo deal daquela area entra no CRM classificado errado, sem erro nenhum.
//
// Nada de ID de Moskit deve ser escrito fora deste arquivo. Se o CRM mudar uma opcao, e aqui.

// Usuario dono de todo contato, deal e nota criados pelo bot. E uma decisao de negocio, nao um
// detalhe tecnico: tudo que o bot cria aparece no CRM atribuido a esta pessoa.
const ATENDENTE_USER_ID = 10101;

const PRODUTO_CONSULTA_PAGA_ID = 10202;

// Campos personalizados do deal.
const CF = {
  TIPO_CONSULTA: 'CF_TipoConsultaEx01',
  ORIGEM: 'CF_OrigemExemplo002',
  CAPTACAO: 'CF_CaptacaoExemp003',
  AREA_DIREITO: 'CF_AreaDireitoEx004',
  RESPONSAVEL: 'CF_ResponsavelEx005',
};

const ORIGEM = {
  'indicacao de clientes': 300101,
  'jusbrasil': 300102,
  'instagram': 300103,
  'artigo': 300104,
  'indicacao de parceiros': 300105,
  'landing page': 300106,
  'youtube': 300107,
  'site': 300108,
  'indicacao de/ou amigos e parentes': 300109,
  'nao identificado': 300110,
  'vsl - trafego pago': 300111,
};

const TIPO_CONSULTA = {
  'consulta gratis': 300201,
  'consulta paga': 300202,
  'sem consulta': 300203,
};

const CAPTACAO = {
  'henrique': 300301,
  'paulo': 300302,
  'tiago': 300303,
};

// Uma chave por opcao do CRM. Apelidos (o que a IA pode escrever em vez do nome oficial) ficam em
// APELIDOS, mais abaixo — misturar os dois aqui apagaria a invariante "nenhum ID repetido" que
// test-moskit-ids.js usa para pegar duas opcoes diferentes apontando pro mesmo ID por engano.
const AREA_DIREITO = {
  'direito administrativo': 300401,
  'direito educacional': 300402,
  'direito imobiliario': 300403,
  'direito previdenciario': 300404,
  'direito de familia': 300405,
  'direito do consumidor': 300406,
  'direito do trabalho': 300407,
  'lgpd': 300408,
  'direito empresarial': 300409,
  'outros': 300410,
  'solucoes medicas': 300411,
};

const RESPONSAVEL_PROCESSO = {
  'henrique': 300501,
  'paulo': 300502,
  'tiago': 300503,
};

// APELIDOS: valor que a IA pode devolver -> chave canonica da tabela correspondente.
//
// Existem porque a busca de opcao exige correspondencia EXATA. O
// casamento por substring que existia antes preenchia mais campos, mas escolhia a opcao errada em
// silencio: "Indicacao" sozinho casava com "Indicacao de clientes", "direito" com "Direito
// Administrativo", "consulta" com "consulta gratis" (R$0 no CRM). Agora o que nao esta aqui nem na
// tabela canonica deixa o campo VAZIO e avisa, em vez de chutar.
//
// Chaves ja normalizadas (minusculo, sem acento, sem pontuacao) — ver normalizarChave.
const APELIDOS = {
  AREA_DIREITO: {
    // Aliases medicos: sem eles, "Direito Medico" cai em null.
    'direito medico e da saude': 'solucoes medicas',
    'direito da saude': 'solucoes medicas',
    'direito medico': 'solucoes medicas',
    'solucoes medicas e da saude': 'solucoes medicas',
    // Como o escritorio chama a area de LGPD no dia a dia (e como o proprio prompt descreve o perfil
    // do Henrique).
    'direito digital': 'lgpd',
    'protecao de dados': 'lgpd',
    // Formas curtas que o modelo usa quando responde sem o prefixo "Direito".
    'administrativo': 'direito administrativo',
    'educacional': 'direito educacional',
    'imobiliario': 'direito imobiliario',
    'previdenciario': 'direito previdenciario',
    'familia': 'direito de familia',
    'direito de familia e sucessoes': 'direito de familia',
    'consumidor': 'direito do consumidor',
    'trabalho': 'direito do trabalho',
    'trabalhista': 'direito do trabalho',
    'direito trabalhista': 'direito do trabalho',
    'empresarial': 'direito empresarial',
  },
  ORIGEM: {
    // O proprio prompt tem as duas grafias: a lista de valores permitidos diz "Indicacao de/ou amigos
    // e parentes" e o exemplo de captacao diz "Indicacao de amigos e parentes".
    'indicacao de amigos e parentes': 'indicacao de/ou amigos e parentes',
    'indicacao de amigos': 'indicacao de/ou amigos e parentes',
    'indicacao de parentes': 'indicacao de/ou amigos e parentes',
    'indicacao de cliente': 'indicacao de clientes',
    'indicacao de parceiro': 'indicacao de parceiros',
    'vsl': 'vsl - trafego pago',
    'trafego pago': 'vsl - trafego pago',
    'nao informado': 'nao identificado',
    'site do escritorio': 'site',
    // "Link na bio": a IA extrai isso quando o cliente cita o link da bio do Instagram; sem o
    // apelido, o campo ficaria vazio em silencio.
    'link na bio': 'instagram',
    'link da bio': 'instagram',
  },
  TIPO_CONSULTA: {
    'consulta gratuita': 'consulta gratis',
    'gratis': 'consulta gratis',
    'cortesia': 'consulta gratis',
    'paga': 'consulta paga',
  },
  CAPTACAO: {
    'henrique brito': 'henrique',
    'henrique vieira brito': 'henrique',
    'dr henrique': 'henrique',
    'paulo teixeira': 'paulo',
    'dr paulo': 'paulo',
    'tiago costa': 'tiago',
    'dr tiago': 'tiago',
  },
  RESPONSAVEL_PROCESSO: {
    'henrique brito': 'henrique',
    'henrique vieira brito': 'henrique',
    'dr henrique': 'henrique',
    'paulo teixeira': 'paulo',
    'dr paulo': 'paulo',
    'tiago costa': 'tiago',
    'dr tiago': 'tiago',
  },
};

// Minusculo, sem acento, sem pontuacao, espacos colapsados. Usado nas duas pontas da busca de opcao,
// entao "Dr. Henrique", "DR HENRIQUE" e "dr henrique" chegam iguais.
function normalizarChave(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Indice de busca por campo: chave normalizada (canonica OU apelido) -> id da opcao. Montado uma vez
// no load para que buscarIdOpcao (index.js) seja O(1) e sem nenhuma heuristica.
function montarIndice(tabela, apelidos = {}) {
  const indice = {};
  for (const [chave, id] of Object.entries(tabela)) indice[normalizarChave(chave)] = id;
  for (const [apelido, canonica] of Object.entries(apelidos)) {
    const id = tabela[canonica];
    if (id === undefined) throw new Error(`APELIDOS: "${apelido}" aponta para chave inexistente "${canonica}"`);
    indice[normalizarChave(apelido)] = id;
  }
  return indice;
}

// A BUSCA vive junto das tabelas de proposito: uma copia de buscarIdOpcao com regra diferente resolve
// o mesmo texto para OUTRA opcao do CRM e grava deal errado. Importando daqui, todo mundo classifica
// igual.
//
// Correspondencia exata depois de normalizar. `aproximado` e so para texto livre que precisa cair na
// opcao mais parecida de uma lista fixa (motivo de perda escrito com as palavras da conversa).
function buscarOpcao(indice, valor, { aproximado = false } = {}) {
  if (!valor) return null;
  const alvo = normalizarChave(valor);
  if (!alvo) return null;

  for (const [chave, id] of Object.entries(indice)) {
    if (normalizarChave(chave) === alvo) return id;
  }
  if (aproximado) {
    for (const [chave, id] of Object.entries(indice)) {
      const normalizada = normalizarChave(chave);
      if (alvo.includes(normalizada) || normalizada.includes(alvo)) return id;
    }
  }
  return null;
}

const INDICE_BUSCA = {
  ORIGEM: montarIndice(ORIGEM, APELIDOS.ORIGEM),
  TIPO_CONSULTA: montarIndice(TIPO_CONSULTA, APELIDOS.TIPO_CONSULTA),
  CAPTACAO: montarIndice(CAPTACAO, APELIDOS.CAPTACAO),
  AREA_DIREITO: montarIndice(AREA_DIREITO, APELIDOS.AREA_DIREITO),
  RESPONSAVEL_PROCESSO: montarIndice(RESPONSAVEL_PROCESSO, APELIDOS.RESPONSAVEL_PROCESSO),
};

// A AREA DO CASO DEFINE O RESPONSAVEL. Regra de negocio do escritorio — se o modelo escolhesse o
// advogado, nada no codigo impediria area de Familia sair com responsavel Henrique.
//
// Chaveado pelo ID da opcao, nao pelo nome: assim apelido de area ("Direito Medico", "familia") ja
// chega resolvido e as duas tabelas nunca podem divergir sobre como uma area se chama.
//
// "Outros" fica FORA de proposito: e caixao de miscelanea e nao tem dono automatico — melhor campo
// vazio para a equipe decidir do que um responsavel sorteado por uma area indefinida.
//
// NAO confundir com captacao: captacao e quem TROUXE o lead (Instagram do Henrique, indicacao) e
// continua independente da area. Lead que veio pelo Henrique com caso educacional fica captacao=Henrique,
// responsavel=Tiago.
const ADVOGADO_POR_AREA_ID = {
  [AREA_DIREITO['direito administrativo']]: 'Henrique',
  [AREA_DIREITO['lgpd']]: 'Henrique',

  [AREA_DIREITO['direito imobiliario']]: 'Paulo',
  [AREA_DIREITO['direito de familia']]: 'Paulo',
  [AREA_DIREITO['direito empresarial']]: 'Paulo',

  [AREA_DIREITO['solucoes medicas']]: 'Tiago',
  [AREA_DIREITO['direito educacional']]: 'Tiago',
  [AREA_DIREITO['direito previdenciario']]: 'Tiago',
  [AREA_DIREITO['direito do consumidor']]: 'Tiago',
  [AREA_DIREITO['direito do trabalho']]: 'Tiago',
};

// Estagios do Funil de Vendas (pipeline id 10303), conforme GET /stages. O MOSKIT_STAGE_MAP de
// index.js guarda o override por env var e a `priority` que decide a ordem do funil (logica de
// negocio, nao identificador do CRM). Se o Moskit renumerar um estagio, o ajuste e so aqui.
const STAGE = {
  agendamento: 400101,
  consulta_agendada: 400102,
  aguardando_condicao: 400103,
  elaboracao_proposta: 400104,
  negociacao: 400105,
  elaboracao_contrato: 400106,
  contrato_enviado: 400107,
};

// Tipos de atividade que representam consulta marcada (GET /activityTypes).
// Ligacao/Email/WhatsApp ficam de fora de proposito: nao viram compromisso de agenda.
const ATIVIDADE_TIPO = {
  reuniao: 20101,          // consulta presencial
  videoconferencia: 20202, // consulta online (a que ganha link do Meet)
};

// Derivado de ATIVIDADE_TIPO para os dois lados nunca divergirem: este Set filtra o que o bot LE do
// Moskit, e ATIVIDADE_TIPO decide o que ele ESCREVE. Manter as duas listas na mao seria repetir aqui
// dentro exatamente o erro que este arquivo existe para impedir.
const ATIVIDADE_TIPOS_CONSULTA = new Set(Object.values(ATIVIDADE_TIPO));

// Valores aceitos em deal.status: o Moskit rejeita qualquer outra grafia com 422
// "Enum must be valid format (OPEN, WON, LOST)".
const STATUS_DEAL = {
  OPEN: 'OPEN',
  WON: 'WON',
  LOST: 'LOST',
};

// GET /lostReasons do Moskit — lista fixa cadastrada no CRM, nao inventada aqui.
// O item com `pipelines: [{id: 10303}]` e especifico do Funil de Vendas.
const LOST_REASON = {
  'fechou com concorrente': 500101,
  'achou nosso valor alto': 500102,
  'fora do perfil de compra': 500103,
  'inviabilidade da acao': 500104,
  'resolveu o problema administrativamente': 500105,
  'nao informou o motivo': 500106,
  'nao quis pagar consulta': 500107,
  'desistiu de entrar com a acao': 500108,
  'escritorio nao possui interesse em prosseguir': 500109,
  'nao quis marcar consulta gratis': 500110,
  // So aparece paginando GET /lostReasons por start= (a primeira pagina vem incompleta). Sem esta
  // linha, `buscarOpcao` nunca elegeria a opcao que o escritorio ja usa, e o fechamento cairia no
  // fallback "nao informou o motivo".
  'apenas consultoria': 500111,
};

// ------------------------------------------------------------
// URL do app do Moskit (o link que o escritorio clica)
// ------------------------------------------------------------
// O link do negocio vai para o Telegram e para a agenda. Escrito a mao em varios pontos, ele e
// COPIA: o dia em que o Moskit trocar o dominio (ja trocou de marca uma vez, dai o "ollow"), todas
// as copias precisam mudar juntas ou divergem em silencio. E a mesma razao pela qual este arquivo
// existe para os IDs.
//
// Pontos antigos que ainda montam o link na mao continuam como estao de proposito: e codigo que
// funciona, e reescrever por reescrever e risco sem retorno. Codigo NOVO le daqui.
const MOSKIT_APP_BASE = String(process.env.MOSKIT_APP_BASE || 'https://app.ollow.com.br').replace(/\/+$/, '');

function linkDeal(dealId) {
  if (!dealId) return null;
  return `${MOSKIT_APP_BASE}/?/deal/${dealId}`;
}

module.exports = {
  MOSKIT_APP_BASE,
  linkDeal,
  ATENDENTE_USER_ID,
  PRODUTO_CONSULTA_PAGA_ID,
  CF,
  ORIGEM,
  TIPO_CONSULTA,
  CAPTACAO,
  AREA_DIREITO,
  RESPONSAVEL_PROCESSO,
  APELIDOS,
  INDICE_BUSCA,
  ADVOGADO_POR_AREA_ID,
  STAGE,
  normalizarChave,
  buscarOpcao,
  ATIVIDADE_TIPO,
  ATIVIDADE_TIPOS_CONSULTA,
  TIPO_CONSULTA_GRATIS_ID: TIPO_CONSULTA['consulta gratis'],
  TIPO_CONSULTA_PAGA_ID: TIPO_CONSULTA['consulta paga'],
  STATUS_DEAL,
  LOST_REASON,
  LOST_REASON_PADRAO_ID: LOST_REASON['nao informou o motivo'],
};
