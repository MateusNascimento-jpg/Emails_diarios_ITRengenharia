'use strict';
// WhatsApp do financeiro com dados fictícios: nada sai para a Meta (fetch simulado)
// e, em modo de teste, o destino é sempre o número de teste, nunca o do cliente.
const test = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, {
  WHATSAPP_FINANCE_ENABLED: 'true',
  WHATSAPP_FINANCE_TEMPLATE_NAME: 'atualizacao_financeira_v1',
  WHATSAPP_FINANCE_TEMPLATE_LANGUAGE: 'pt_BR',
  WHATSAPP_ATIVO: 'true',
  WHATSAPP_SIMULAR: 'false',
  WHATSAPP_MODO_TESTE: 'true',
  WHATSAPP_TEST_NUMBER: '5561900000001',
  WHATSAPP_ACCESS_TOKEN: 'token-ficticio',
  WHATSAPP_PHONE_NUMBER_ID: '000000000000000',
  WHATSAPP_TEMPLATE_HEADER_TYPE: 'image',
  WHATSAPP_TEMPLATE_HEADER_MEDIA_ID: '',
  WHATSAPP_TEMPLATE_HEADER_MEDIA_URL: 'https://example.test/logo-whatsapp.jpeg',
});
const { statusFinanceiro, montarPayloadFinanceiro, enviarAvisoFinanceiroWhatsApp } = require('../finance_whatsapp');
const { event, access } = require('../billing/fixtures');

const agora = Date.parse('2026-11-04T12:00:00Z');

test('status de cada aviso, com a data no formato brasileiro', () => {
  const comVenc = (type, dueDate) => ({ ...event(type), dueDate });
  assert.equal(statusFinanceiro(comVenc('BOLETO_AVAILABLE', '2026-11-10'), agora), 'Boleto disponível – vence em 10/11/2026');
  assert.equal(statusFinanceiro(comVenc('BOLETO_AVAILABLE', '2026-11-01'), agora), 'Boleto disponível – venceu em 01/11/2026');
  assert.equal(statusFinanceiro(comVenc('BOLETO_AVAILABLE', null), agora), 'Boleto disponível');
  assert.equal(statusFinanceiro(comVenc('BOLETO_D_MINUS_1', '2026-11-05'), agora), 'Boleto vence amanhã (05/11/2026)');
  assert.equal(statusFinanceiro(comVenc('BOLETO_DUE_TODAY', '2026-11-04'), agora), 'Boleto vence hoje (04/11/2026)');
  assert.equal(statusFinanceiro(comVenc('BOLETO_OVERDUE_REMINDER', '2026-10-30'), agora), 'Pagamento pendente – venceu em 30/10/2026');
  assert.equal(statusFinanceiro(event('BOLETO_UPDATED'), agora), 'Boleto atualizado');
  assert.equal(statusFinanceiro(event('NFSE_AVAILABLE'), agora), 'Nota fiscal disponível');
  assert.equal(statusFinanceiro(event('BOLETO_PAYMENT_RECORDED'), agora), null, 'pagamento registrado não dispara');
});

test('payload: template novo, logo no cabeçalho e as 3 variáveis nomeadas em negrito', () => {
  const p = { ...event('BOLETO_AVAILABLE'), dueDate: '2026-11-10' };
  const payload = montarPayloadFinanceiro({ evento: p, telefone: '5561900000001', agora });
  assert.equal(payload.template.name, 'atualizacao_financeira_v1');
  assert.equal(payload.template.language.code, 'pt_BR');
  assert.deepEqual(payload.template.components[0], { type: 'header', parameters: [{ type: 'image', image: { link: 'https://example.test/logo-whatsapp.jpeg' } }] });
  assert.deepEqual(payload.template.components[1].parameters.map(x => [x.parameter_name, x.text]), [
    ['contract_name', '*C-EXEMPLO*'],
    ['installment', '*Parcela Única*'],
    ['financial_status', '*Boleto disponível – vence em 10/11/2026*'],
  ]);
  assert.equal(payload.template.components.length, 2, 'botão "Portal do Cliente" é fixo do template, sem parâmetro');
  const comAsterisco = montarPayloadFinanceiro({ evento: { ...p, contractName: 'C*105*' }, telefone: '5561900000001', agora });
  assert.equal(comAsterisco.template.components[1].parameters[0].text, '*C105*', 'asterisco do cadastro não quebra o negrito');
});

test('envio: em modo de teste vai só ao número de teste; sem cadastro do CNPJ, nada sai', async () => {
  const chamadas = [];
  const fetcher = async (url, options) => { chamadas.push({ url, body: JSON.parse(options.body) }); return new Response('{"messages":[{"id":"wamid.teste"}]}', { status: 200 }); };
  const diretorio = { siglaField: 'Sigla Cliente', records: [{ id: 'recCLIENTE000001', fields: {
    CNPJ: '12.345.678/0001-95', 'ID Cliente': 'Cliente Exemplo', 'Sigla Cliente': 'EXE',
    'Email Cliente': 'financeiro@example.test', 'WhatsApp do Cliente': '61 98888-7777; 61 97777-6666',
  } }] };
  const p = { ...event('BOLETO_D_MINUS_1'), dueDate: '2026-11-05' };
  const r = await enviarAvisoFinanceiroWhatsApp({ evento: p, access: access(p), agora, carregarClientes: async () => diretorio, fetcher });
  assert.deepEqual([r.ok, r.enviados, r.destinos, r.modoTeste], [true, 1, 1, true]);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].body.to, '5561900000001', 'nunca o telefone real do cliente em modo de teste');
  assert.match(chamadas[0].url, /\/000000000000000\/messages$/);
  assert.equal(chamadas[0].body.template.components[1].parameters[2].text, '*Boleto vence amanhã (05/11/2026)*');

  chamadas.length = 0;
  const outro = await enviarAvisoFinanceiroWhatsApp({ evento: p, access: { ...access(p), cnpj: '99999999000199' }, agora, carregarClientes: async () => diretorio, fetcher });
  assert.deepEqual([outro.ignorado, outro.motivo, chamadas.length], [true, 'cliente-nao-encontrado', 0]);
  const pago = await enviarAvisoFinanceiroWhatsApp({ evento: event('BOLETO_PAYMENT_RECORDED'), access: access(p), agora, carregarClientes: async () => diretorio, fetcher });
  assert.deepEqual([pago.motivo, chamadas.length], ['evento-sem-whatsapp', 0]);
});
