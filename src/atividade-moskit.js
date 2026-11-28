// Monta a Atividade que representa a consulta na AGENDA do Moskit.
//
// Ate aqui a integracao era de mao unica: sincronizarAtividadesMoskit levava atividade do CRM para o
// Google Agenda, mas o agendamento nascido da conversa (dupla confirmacao cliente+equipe) so virava
// evento no Google e uma NOTA no negocio. Quem trabalha dentro do Moskit nao via o compromisso.
//
// A logica fica aqui, fora do index.js, para ser testavel sem rede e sem banco — e porque o unico
// ponto de verdade que importa nela e delicado: a conversao do horario.

const { ATIVIDADE_TIPO, ATENDENTE_USER_ID } = require('./moskit-ids');

// O pipeline trabalha com horario "naive": "2026-08-05T17:30:00", sem Z e sem offset, significando
// SEMPRE a hora local do escritorio (ver o comentario de TZ_ESCRITORIO em index.js). O Google Agenda
// aceita isso diretamente, junto de `timeZone` — o Moskit nao: `dueDate` e um instante absoluto.
//
// Por isso a conversao nao pode ser `new Date(naive)` (interpreta no fuso do servidor; se ele roda em UTC,
// a consulta das 17h30 iria para as 14h30 na agenda do escritorio) nem `${naive}Z`. E tambem nao
// deve fixar "-03:00" na mao: TZ_ESCRITORIO e configuravel, e o resto do codigo nunca chuta offset.
// O offset e perguntado ao proprio Intl, para o instante em questao.
function offsetDoFuso(instante, timeZone) {
  const parte = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instante)
    .find((p) => p.type === 'timeZoneName');
  // Formatos possiveis: "GMT-03:00", "GMT-3", "GMT" (fuso zero).
  const casado = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(parte?.value || '');
  if (!casado) return 0;
  const sinal = casado[1] === '-' ? -1 : 1;
  return sinal * (Number(casado[2]) * 60 + Number(casado[3] || 0));
}

// Converte o horario naive do escritorio no instante absoluto (ISO com Z) que o Moskit espera.
// Devolve null para entrada invalida, para o chamador poder desistir sem mandar lixo ao CRM.
function horarioNaiveParaInstante(horarioNaive, timeZone) {
  if (typeof horarioNaive !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(horarioNaive)) return null;

  // Primeiro palpite: le a string como se fosse UTC. O offset real do fuso naquele ponto do
  // calendario e entao descontado. Dois passos porque o offset pode depender da propria data
  // (horario de verao em fusos que ainda o praticam) — o primeiro palpite erra por no maximo
  // algumas horas, o que basta para cair no periodo certo.
  const palpite = new Date(`${horarioNaive}Z`);
  if (Number.isNaN(palpite.getTime())) return null;
  const offset1 = offsetDoFuso(palpite, timeZone);
  const corrigido = new Date(palpite.getTime() - offset1 * 60 * 1000);
  const offset2 = offsetDoFuso(corrigido, timeZone);
  const instante = offset2 === offset1 ? corrigido : new Date(palpite.getTime() - offset2 * 60 * 1000);
  return instante.toISOString();
}

// Duracao media de uma consulta — o mesmo 1h que criarEventoGoogleCalendar usa no evento do Google.
// Os dois precisam continuar iguais: sao o mesmo compromisso em duas agendas.
const DURACAO_CONSULTA_MIN = 60;

// `presencial` vem do mesmo sinal que decide se o evento do Google ganha link do Meet
// (dados.modalidade_consulta === 'presencial'), para o tipo da atividade nunca contradizer o evento.
function montarPayloadAtividade({ dealId, contatoId, titulo, assunto, dueDate, presencial, meetLink, duracaoMin }) {
  if (!dealId || !dueDate) return null;

  const notas = [
    assunto ? `Assunto: ${assunto}` : '',
    meetLink ? `Link do Meet: ${meetLink}` : '',
    `Negócio no Moskit: https://app.ollow.com.br/?/deal/${dealId}`,
    'Agendado automaticamente pelo bot do WhatsApp após confirmação do cliente e da equipe.',
  ].filter(Boolean).join('\n');

  return {
    title: titulo || 'Consulta agendada',
    type: { id: presencial ? ATIVIDADE_TIPO.reuniao : ATIVIDADE_TIPO.videoconferencia },
    dueDate,
    duration: duracaoMin || DURACAO_CONSULTA_MIN,
    notes: notas,
    deals: [{ id: dealId }],
    ...(contatoId ? { contacts: [{ id: contatoId }] } : {}),
    responsible: { id: ATENDENTE_USER_ID },
    createdBy: { id: ATENDENTE_USER_ID },
  };
}

// ------------------------------------------------------------
// O espelho nativo do Moskit no Google Agenda
// ------------------------------------------------------------
// O proprio Moskit sincroniza atividade com o Google Agenda quando a conta do escritorio esta
// conectada nas configuracoes DELE — e o evento que ele cria tem id `oll<activity_id>`. Ou seja: a
// mesma consulta pode ganhar DOIS eventos, o nosso (criarEventoGoogleCalendar, id gerado pelo
// Google) e o espelho dele, com mesmo titulo e mesmo horario — o nosso com link do Meet e o espelho
// sem nada. Na agenda isso aparece como "duas reunioes iguais".
//
// O prefixo fica aqui, num lugar so, porque a mesma string decide tres coisas diferentes em
// index.js (achar o espelho, saber se o evento que a trava guardou E o espelho, e apagar a
// duplicata) — e escrever `'oll' + id` na mao em cada uma delas e como as divergencias que
// src/moskit-ids.js existe para impedir.
const ID_ESPELHO_NATIVO_PREFIXO = 'oll';

function idEspelhoNativo(atividadeId) {
  return `${ID_ESPELHO_NATIVO_PREFIXO}${atividadeId}`;
}

// Verdadeiro quando o evento guardado em atividades_sincronizadas E o proprio espelho do Moskit —
// caso em que ele NAO e duplicata nenhuma, e sim a unica copia da reuniao (o branch `eventoNativo`
// de sincronizarAtividadesMoskit adota o espelho quando ele chega primeiro). Apagar esse seria
// tirar a consulta da agenda.
function ehIdEspelhoNativo(eventoId) {
  return typeof eventoId === 'string' && eventoId.startsWith(ID_ESPELHO_NATIVO_PREFIXO);
}

// ⚠️ Evento APAGADO continua sendo devolvido pelo `events.get` do Google, com `status: "cancelled"`
// — nao vira 404. Se o codigo so testar `if (eventoNativo)`, um espelho apagado faz o bot concluir
// "o Moskit ja sincronizou essa" e NUNCA criar o evento proprio — a reuniao fica fora de qualquer
// agenda. Tratar cancelado como inexistente devolve essa atividade ao caminho normal de criacao.
function espelhoNativoValido(evento) {
  return !!evento && evento.status !== 'cancelled';
}

// Uma reuniao digitada por uma PESSOA no CRM ja e a autorizacao dela mesma: alguem do escritorio
// abriu o negocio e marcou. O portao de comprovante (autorizacaoParaAgendar) existe para o bot nao
// marcar consulta por inferencia da IA sem pagamento confirmado — aplica-lo a uma decisao humana
// explicita e o bot sobrepondo a equipe, o oposto do que o resto do projeto faz (custom_fields_bot,
// campos_travados, travado_humano: valor humano divergente TRAVA o campo para sempre).
//
// Os pares source|origin que o Moskit grava sao disjuntos, e e isso que torna a regra segura:
//   MANUAL        | Moskit        <- pessoa digitando no CRM (esta funcao)
//   MOSKIT_API_V2 | Moskit Boost  <- automacao de captacao de lead, NAO e decisao humana
//   MOSKIT_API_V2 | BOT_WHATSAPP  <- o proprio bot
//   MOSKIT_BOOST  | Moskit Boost
// Exigir os DOIS campos (e nao so `source`) e o que mantem o Boost de fora: ele nunca deve furar o
// portao de pagamento, porque ali nao houve pessoa nenhuma decidindo.
function atividadeCriadaPorHumano(atividade) {
  return atividade?.source === 'MANUAL' && atividade?.origin === 'Moskit';
}

module.exports = {
  DURACAO_CONSULTA_MIN,
  horarioNaiveParaInstante,
  montarPayloadAtividade,
  ID_ESPELHO_NATIVO_PREFIXO,
  idEspelhoNativo,
  ehIdEspelhoNativo,
  espelhoNativoValido,
  atividadeCriadaPorHumano,
};
