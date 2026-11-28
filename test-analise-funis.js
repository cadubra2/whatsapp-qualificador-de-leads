// Testes PUROS de analisar-funis-paridade.js — sem rede, sem CRM. Rodar com:
//   node test-analise-funis.js
//
// Duas invariantes:
//
//   1) A TRAVA DE ESCRITA. O script so le o CRM e nao tem flag --aplicar; o que garante isso
//      nao e revisao de codigo, e o interceptor do axios. Garantia que ninguem verifica nao e
//      garantia — mesmo motivo de test-auditoria-crm.js. Aqui a trava e exercitada pelo caminho REAL:
//      o require do proprio script e que a instala.
//
//   2) MESMO_CASO x CASO_DIFERENTE. E a decisao que separa "o bot classificou diferente do
//      escritorio" de "sao dois casos diferentes do mesmo cliente". Trocar uma pela outra nao quebra
//      nada visivelmente: produz uma taxa de concordancia baixa e falsa, e o relatorio continua
//      parecendo normal. Os pares abaixo seguem os formatos de nome do CRM (dados ficticios).
const analise = require('./analisar-funis-paridade');
const MOSKIT_IDS = require('./src/moskit-ids');

let passou = 0;
let falhou = 0;

function checar(nome, condicao, detalhe) {
  if (condicao) {
    passou++;
    console.log(`  ✅ ${nome}`);
  } else {
    falhou++;
    console.log(`  ❌ ${nome}${detalhe !== undefined ? ` — obtido: ${JSON.stringify(detalhe)}` : ''}`);
  }
}

// ================================================================================================
console.log('\n🏷️  prefixo [COPIA] (negocio clonado para o funil de teste)');

checar('reconhece o prefixo', analise.ehCopia('[COPIA] Dr Otto Barreto - Revisao de contrato bancario'));
checar('nao confunde negocio normal', !analise.ehCopia('Celia - Usucapiao'));
checar(
  'remove o prefixo para o pareamento casar com o original',
  analise.SEM_COPIA('[COPIA] Dr Otto Barreto - Revisao de contrato bancario') === 'Dr Otto Barreto - Revisao de contrato bancario',
  analise.SEM_COPIA('[COPIA] Dr Otto Barreto - Revisao de contrato bancario')
);

// ================================================================================================
console.log('\n✂️  parte do CASO no nome do negocio');

checar('corta no " - "', analise.casoDe('Celia - Usucapiao') === 'Usucapiao', analise.casoDe('Celia - Usucapiao'));
// Nome digitado sem espaco antes do traco. Sem o fallback, casoDe devolveria null e
// o par cairia em CASO_DIFERENTE por falta de texto — silenciosamente fora da taxa de concordancia.
checar(
  'sem espaco antes do traco, usa o nome inteiro em vez de null',
  analise.casoDe('Ulisses- Revisão contratual') === 'Ulisses- Revisão contratual',
  analise.casoDe('Ulisses- Revisão contratual')
);
checar('ignora o prefixo [COPIA]', analise.casoDe('[COPIA] Nadia Freire - Consulta juridica') === 'Consulta juridica', analise.casoDe('[COPIA] Nadia Freire - Consulta juridica'));

// ================================================================================================
console.log('\n⚖️  MESMO_CASO x CASO_DIFERENTE (pares no formato do CRM)');

const rel = (a, b) => analise.relacaoDoPar({ name: a }, { name: b });

// Clone: mesmo caso POR CONSTRUCAO — a copia reproduz o negocio original pelo proprio pipeline,
// entao este par e a amostra de referencia e nunca pode cair em CASO_DIFERENTE.
checar(
  'clone e sempre MESMO_CASO',
  rel('[COPIA] Dr Otto Barreto - Revisao de contrato bancario', 'Dr Otto Barreto - Revisao de contrato bancario') === 'MESMO_CASO',
  rel('[COPIA] Dr Otto Barreto - Revisao de contrato bancario', 'Dr Otto Barreto - Revisao de contrato bancario')
);

// Acento so de um lado: "Inventario" (bot) x "Inventário" (principal). Comparar sem normalizar
// jogaria este par para CASO_DIFERENTE e ele sairia da conta sem ninguem notar.
checar(
  'Celia: acento diferente continua MESMO_CASO',
  rel('Celia - Usucapiao', 'Celia Moura - Usucapião') === 'MESMO_CASO',
  rel('Celia - Usucapiao', 'Celia Moura - Usucapião')
);
checar(
  'Caio: nome mais curto de um lado, mesmo caso',
  rel('Caio Renato Matos Duarte - Cobrança indevida', 'Caio Duarte - Cobrança indevida') === 'MESMO_CASO',
  rel('Caio Renato Matos Duarte - Cobrança indevida', 'Caio Duarte - Cobrança indevida')
);

// Os tres pares que NAO podem contar como erro do bot: e o mesmo cliente com DOIS assuntos, e
// classificacao diferente ai e o comportamento CORRETO.
checar(
  'Rodrigo: aluguel x transito = CASO_DIFERENTE',
  rel('Rodrigo Pires Valente Soares - Revisão de aluguel', 'Rodrigo Pires - Acidente de trânsito') === 'CASO_DIFERENTE',
  rel('Rodrigo Pires Valente Soares - Revisão de aluguel', 'Rodrigo Pires - Acidente de trânsito')
);
checar(
  'Sabrina: pensao x guarda = CASO_DIFERENTE',
  rel('Sabrina Torres Neves - Pensão alimentícia', 'Sabrina Torres - Guarda compartilhada') === 'CASO_DIFERENTE',
  rel('Sabrina Torres Neves - Pensão alimentícia', 'Sabrina Torres - Guarda compartilhada')
);
checar(
  'Tereza: rescisao x horas extras = CASO_DIFERENTE',
  rel('Tereza Galvao - Rescisão de contrato de trabalho', 'Tereza Galvao - horas extras') === 'CASO_DIFERENTE',
  rel('Tereza Galvao - Rescisão de contrato de trabalho', 'Tereza Galvao - horas extras')
);

// ================================================================================================
console.log('\n👤 a PESSOA tem de bater, nao so o texto do caso');

// Sem esta conferencia o pareamento por nome une gente DIFERENTE que compartilha o vocabulario do
// caso, e os pares falsos entram na taxa de concordancia como se o bot tivesse errado a area. O
// sintoma e mudo: o relatorio continua parecendo normal, so com a concordancia mais baixa.
const dup = require('./src/duplicidade');
function normalizarUniverso(nomes) {
  const norm = nomes.map((name, i) => dup.normalizarDeal({ id: i + 1, name, contacts: [] }));
  dup.aplicarFrequenciaTokens(norm);
  return norm;
}
const [lorena, caio, vicente, ivan1, ivan2, celiaBot, celiaPrin] = normalizarUniverso([
  'Lorena Brandt - Cobrança indevida',
  'Caio Duarte - Cobrança indevida',
  'Vicente Lobo - Revisão de benefício - Auxilio Doenca Pelo INSS',
  'Teodoro - Revisão de benefício do auxílio doença',
  'Teodoro - Revisão de benefício do auxílio doença pelo INSS',
  'Celia - Usucapiao',
  'Celia Moura - Usucapião',
]);
const semSinal = new Set(['nome_parecido']);

checar(
  'Lorena x Caio NAO e par (so o tipo de caso coincide)',
  analise.mesmaPessoa(lorena, caio, semSinal) === false
);
checar(
  'Vicente x Teodoro NAO e par (so o tipo de caso coincide)',
  analise.mesmaPessoa(vicente, ivan1, semSinal) === false
);
checar('Teodoro x Teodoro continua sendo par', analise.mesmaPessoa(ivan1, ivan2, semSinal) === true);
checar('Celia x Celia Moura continua sendo par', analise.mesmaPessoa(celiaBot, celiaPrin, semSinal) === true);

// O outro lado do mesmo erro: medir o nome INTEIRO (`classificarParNomeCaso`) faz os tokens do caso
// diluirem o nome quando o caso e OUTRO, e a MESMA pessoa cai abaixo do limiar e some do relatorio em
// silencio. Nome abreviado num funil e completo no outro e o normal
// neste CRM, entao esses tres tem de continuar passando.
const [muriloLongo, muriloCurto, sabrinaLonga, sabrinaCurta, rodrigoLongo, rodrigoCurto] = normalizarUniverso([
  'Murilo Antunes Peixoto de Lara Campos - Multa de trânsito',
  'Murilo Peixoto - Plano de saúde',
  'Sabrina Torres Neves - Pensão alimentícia',
  'Sabrina Torres - Guarda compartilhada',
  'Rodrigo Pires Valente Soares - Revisão de aluguel',
  'Rodrigo Pires - Acidente de trânsito',
]);
checar('Murilo completo x abreviado, casos diferentes: mesma pessoa', analise.mesmaPessoa(muriloLongo, muriloCurto, semSinal) === true);
checar('Sabrina completa x abreviada, casos diferentes: mesma pessoa', analise.mesmaPessoa(sabrinaLonga, sabrinaCurta, semSinal) === true);
checar('Rodrigo completo x abreviado, casos diferentes: mesma pessoa', analise.mesmaPessoa(rodrigoLongo, rodrigoCurto, semSinal) === true);
// E o par continua sendo CASO_DIFERENTE — mesma pessoa NAO implica mesmo caso, que e justamente a
// razao de as duas perguntas terem funcoes separadas.
checar(
  'mesma pessoa com caso diferente segue CASO_DIFERENTE',
  analise.relacaoDoPar({ name: 'Sabrina Torres Neves - Pensão alimentícia' }, { name: 'Sabrina Torres - Guarda compartilhada' }) === 'CASO_DIFERENTE'
);
// Contato/telefone provam a pessoa por conta propria — nome curto ou apelido nao pode derrubar um par
// que o CRM ja afirma ser a mesma ficha.
checar(
  'mesmo contato dispensa a conferencia textual',
  analise.mesmaPessoa(lorena, caio, new Set(['mesmo_contato'])) === true
);
checar(
  'mesmo telefone dispensa a conferencia textual',
  analise.mesmaPessoa(lorena, caio, new Set(['mesmo_telefone'])) === true
);

// ================================================================================================
console.log('\n🏷️  decodificacao dos campos personalizados (rotulo vem de src/moskit-ids.js)');

const dealFake = {
  entityCustomFields: [
    { id: MOSKIT_IDS.CF.AREA_DIREITO, options: [MOSKIT_IDS.AREA_DIREITO['direito de familia']] },
    { id: MOSKIT_IDS.CF.TIPO_CONSULTA, options: [MOSKIT_IDS.TIPO_CONSULTA['consulta paga']] },
    { id: MOSKIT_IDS.CF.ORIGEM, options: [999999] },
  ],
};
const v = analise.decodificar(dealFake);
checar('id conhecido vira o rotulo do CRM', v.area_direito === 'direito de familia', v.area_direito);
checar('tipo de consulta decodificado', v.tipo_consulta === 'consulta paga', v.tipo_consulta);
// Id fora da lista NUNCA pode virar nome inventado: sai marcado, para quem le saber que falta
// cadastrar a opcao em src/moskit-ids.js.
checar('id desconhecido sai como id:NNN, nunca um nome chutado', v.origem === 'id:999999', v.origem);
checar('campo ausente e null, nao string vazia', v.captacao === null, v.captacao);

// ================================================================================================
console.log('\n🔒 trava de escrita (instalada pelo require do proprio script)');

const axios = require('axios');

(async () => {
  for (const metodo of ['post', 'put', 'patch', 'delete']) {
    let mensagem = '';
    try {
      await axios({ method: metodo, url: 'http://127.0.0.1:9/deals', data: {} });
    } catch (e) {
      mensagem = e.message;
    }
    checar(`${metodo.toUpperCase()} e bloqueado antes de sair da maquina`, mensagem.includes('TRAVA DE ESCRITA'), mensagem);
  }

  // GET tem de passar pela trava (falhando so na conexao com a porta de descarte). Se ela bloqueasse
  // GET tambem, o script nao leria nada — e os testes acima continuariam verdes.
  let mensagemGet = '';
  try {
    await axios.get('http://127.0.0.1:9/deals');
  } catch (e) {
    mensagemGet = e.message;
  }
  checar('GET NAO e bloqueado', !mensagemGet.includes('TRAVA DE ESCRITA'), mensagemGet);

  console.log(`\n${'='.repeat(60)}`);
  console.log(`${passou} passaram, ${falhou} falharam`);
  console.log('='.repeat(60));
  process.exit(falhou ? 1 : 0);
})();
