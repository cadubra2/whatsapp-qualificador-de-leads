// Definicao unica de "qual e a chave desta conversa".
//
// O chat_id vinha de tres lugares diferentes, cada um com seu formato:
//   webhook incoming -> msg.sender.id
//   webhook outgoing -> body.conversation.participantId
//   polling          -> conv.participantId
// e o telefone era normalizado com `.replace(/\D/g,'').slice(-13)` copiado em quatro pontos.
// Formatos divergentes geravam LINHAS SEPARADAS em `conversations` para o mesmo cliente — dois
// historicos parciais, cada um com sua propria extracao e seu proprio deal.

// Menos de 8 digitos nao identifica um telefone com seguranca (mesma guarda que
// buscarOuCriarContato ja usava para evitar match por substring).
const MIN_DIGITOS = 8;
const MAX_DIGITOS = 13;

function chaveConversa(bruto) {
  const digitos = String(bruto || '').replace(/\D/g, '');
  if (digitos.length < MIN_DIGITOS) return null;
  return digitos.slice(-MAX_DIGITOS);
}

// Duas chaves apontam para o mesmo cliente? Compara pelos ultimos 8 digitos, que sobrevivem a
// diferencas de DDI/nono digito entre as fontes.
function mesmoTelefone(a, b) {
  const ca = chaveConversa(a);
  const cb = chaveConversa(b);
  if (!ca || !cb) return false;
  return ca.slice(-8) === cb.slice(-8);
}

// Tira o DDI 55 quando ele esta presente, para sobrar "DDD + numero". Numero brasileiro completo tem
// 10 (fixo/celular antigo) ou 11 (celular com o nono digito) digitos depois do DDI; com o 55 na
// frente vira 12 ou 13. Abaixo disso nao da pra afirmar que os dois primeiros digitos sao DDD.
function semDdi(digitos) {
  if (digitos.length >= 12 && digitos.startsWith('55')) return digitos.slice(2);
  return digitos;
}

// A comparacao usada para decidir se dois cadastros sao a MESMA PESSOA — mais rigorosa que
// mesmoTelefone, porque o custo do erro e diferente.
//
// Numa base de contatos de tamanho real, sufixos de 8 digitos se repetem: a maioria e a mesma pessoa
// cadastrada duas vezes — o caso que queremos unificar —, mas parte sao pessoas DIFERENTES, com DDDs
// diferentes e os mesmos 8 digitos finais (ex.: "55 99 90000005" x "55 34 90000005"). Casar esses
// dois poria o negocio de um cliente sob a ficha de outro — vazamento de dado entre clientes, e do
// tipo que ninguem descobre lendo, porque os dois registros parecem plausiveis.
//
// `mesmoTelefone` continua como esta para o uso original (lista curta da equipe em ehInterno, onde
// colisao e improvavel e o custo e outro); o casamento de CONTATO exige tambem o DDD quando os dois
// lados o tem.
function mesmoClienteTelefone(a, b) {
  const ca = chaveConversa(a);
  const cb = chaveConversa(b);
  if (!ca || !cb) return false;
  if (ca.slice(-8) !== cb.slice(-8)) return false;

  const na = semDdi(ca);
  const nb = semDdi(cb);
  // So exige DDD igual quando os DOIS lados tem DDD para comparar (>= 10 digitos). Numero curto
  // (gravado sem DDD) continua casando pelo sufixo — nao da pra exigir o que nao foi informado.
  if (na.length >= 10 && nb.length >= 10) return na.slice(0, 2) === nb.slice(0, 2);
  return true;
}

// ------------------------------------------------------------
// Numeros internos (equipe/socios) — nunca viram lead
// ------------------------------------------------------------
// A lista vem do .env (nao fixa no codigo, onde fica desatualizada e numero interno faltando vira
// lead e deal no CRM) e a comparacao e por sufixo de 8 digitos: igualdade exata nao tolera variacao
// de nono digito, DDI ou formatacao — o mesmo interno com o numero escrito de outro jeito furaria o
// bloqueio.
const SUFIXO_COMPARACAO = 8;

function carregarInternos(bruto) {
  return new Set(
    String(bruto || '')
      .split(/[,;\s]+/)
      .map((n) => chaveConversa(n))
      .filter(Boolean)
      .map((c) => c.slice(-SUFIXO_COMPARACAO))
  );
}

const TEAM_SUFIXOS = carregarInternos(process.env.TEAM_PHONES);

function ehInterno(bruto) {
  const c = chaveConversa(bruto);
  return !!c && TEAM_SUFIXOS.has(c.slice(-SUFIXO_COMPARACAO));
}

module.exports = {
  chaveConversa,
  mesmoTelefone,
  mesmoClienteTelefone,
  ehInterno,
  carregarInternos,
  TEAM_SUFIXOS,
  MIN_DIGITOS,
  MAX_DIGITOS,
  SUFIXO_COMPARACAO,
};
