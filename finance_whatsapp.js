'use strict';

// WhatsApp do financeiro: acompanha cada e-mail de cobrança (boleto disponível,
// lembretes de vencimento, atraso, boleto atualizado e nota fiscal) com o template
// aprovado pela Meta (WHATSAPP_FINANCE_TEMPLATE_NAME, categoria UTILITY).
// Desligado por padrão (WHATSAPP_FINANCE_ENABLED). Usa a mesma escolha de destino
// do fluxo diário: WHATSAPP_MODO_TESTE nunca envia ao cliente real, e números
// bloqueados ou compartilhados seguem as mesmas regras. O template v3 não muda.

require('dotenv').config({ quiet: true });
const { escolherTelefonesDestino, CONFIG: META } = require('./enviar_whatsapp.js');
const { normalizarParametroMeta, validarPayloadTemplateMeta, CONFIG: TEMPLATE } = require('./whatsapp_template.js');
const { carregarClientesAcesso, enriquecerClientes } = require('./client_directory');
const { documento } = require('./lib/portal-access');
const { today } = require('./billing/contract');

function textoEnv(nome, padrao = '') {
  return String(process.env[nome] ?? padrao).trim();
}

const CONFIG = Object.freeze({
  ativo: /^(1|true|sim|yes|on)$/i.test(textoEnv('WHATSAPP_FINANCE_ENABLED')),
  templateName: textoEnv('WHATSAPP_FINANCE_TEMPLATE_NAME'),
  templateLanguage: textoEnv('WHATSAPP_FINANCE_TEMPLATE_LANGUAGE', 'pt_BR'),
});

const dataBR = d => d.split('-').reverse().join('/');

// Texto da variável {{financial_status}}. "Pagamento registrado" não dispara:
// o e-mail dele não tem PDF, e o texto aprovado fala do documento em PDF.
function statusFinanceiro(evento, agora = Date.now()) {
  const d = evento?.dueDate ? dataBR(evento.dueDate) : null;
  switch (evento?.type) {
    case 'BOLETO_AVAILABLE':
      if (!d) return 'Boleto disponível';
      return evento.dueDate < today(agora) ? `Boleto disponível – venceu em ${d}` : `Boleto disponível – vence em ${d}`;
    case 'BOLETO_D_MINUS_1': return d && `Boleto vence amanhã (${d})`;
    case 'BOLETO_DUE_TODAY': return d && `Boleto vence hoje (${d})`;
    case 'BOLETO_OVERDUE_REMINDER': return d && `Pagamento pendente – venceu em ${d}`;
    case 'BOLETO_UPDATED': return 'Boleto atualizado';
    case 'NFSE_AVAILABLE': return 'Nota fiscal disponível';
    default: return null;
  }
}

// Mesmo logo do template diário (WHATSAPP_TEMPLATE_HEADER_MEDIA_ID ou _URL).
function cabecalho() {
  if (TEMPLATE.headerMediaId) return { type: 'header', parameters: [{ type: 'image', image: { id: TEMPLATE.headerMediaId } }] };
  if (/^https:\/\/[^\s]+$/i.test(TEMPLATE.headerMediaUrl || '')) {
    return { type: 'header', parameters: [{ type: 'image', image: { link: TEMPLATE.headerMediaUrl } }] };
  }
  throw new Error('Defina WHATSAPP_TEMPLATE_HEADER_MEDIA_ID ou WHATSAPP_TEMPLATE_HEADER_MEDIA_URL (HTTPS) para o logo.');
}

function montarPayloadFinanceiro({ evento, telefone, agora = Date.now() }) {
  const status = statusFinanceiro(evento, agora);
  if (!status) throw new Error('Evento financeiro sem aviso de WhatsApp.');
  // Negrito do WhatsApp nos valores: o modelo aprovado não tem os asteriscos. Um "*" vindo do cadastro sai antes,
  // para não quebrar a marcação.
  const parametro = (nome, valor) => ({
    type: 'text',
    parameter_name: nome,
    text: `*${normalizarParametroMeta(String(valor).replace(/\*/g, '').slice(0, 120))}*`,
  });
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: telefone,
    type: 'template',
    template: {
      name: CONFIG.templateName,
      language: { code: CONFIG.templateLanguage },
      components: [
        cabecalho(),
        {
          type: 'body',
          parameters: [
            parametro('contract_name', evento.contractName),
            parametro('installment', evento.installment),
            parametro('financial_status', status),
          ],
        },
      ],
    },
  };
  validarPayloadTemplateMeta(payload);
  return payload;
}

async function enviarAvisoFinanceiroWhatsApp({ evento, access, agora = Date.now(), carregarClientes = null, fetcher = fetch }) {
  if (!CONFIG.ativo || !META.ativo || META.simular) return { ok: true, ignorado: true, motivo: 'desativado-ou-simulacao' };
  if (!CONFIG.templateName) return { ok: false, ignorado: true, motivo: 'template-nao-configurado' };
  if (!META.accessToken || !META.phoneNumberId) return { ok: false, ignorado: true, motivo: 'meta-nao-configurada' };
  if (!statusFinanceiro(evento, agora)) return { ok: true, ignorado: true, motivo: 'evento-sem-whatsapp' };
  // O CNPJ vem só da prova assinada pelo Portal, nunca do evento.
  const cnpj = documento(access?.cnpj);
  if (cnpj.length !== 14) return { ok: false, ignorado: true, motivo: 'sem-cnpj' };
  const diretorio = await (carregarClientes || (() => carregarClientesAcesso(require('./airtable').requisitarAirtable)))();
  const registro = diretorio.records.find(r => documento(r.fields?.CNPJ) === cnpj);
  if (!registro) return { ok: false, ignorado: true, motivo: 'cliente-nao-encontrado' };
  const [cliente] = enriquecerClientes([{ clienteId: registro.id, ordens: [] }], diretorio);
  const escolha = escolherTelefonesDestino(cliente);
  if (!escolha.ok) return { ok: false, ignorado: true, motivo: escolha.motivo };
  let enviados = 0;
  for (const destino of escolha.destinos) {
    const payload = montarPayloadFinanceiro({ evento, telefone: destino.telefone, agora });
    const resp = await fetcher(`${META.graphBaseUrl}/${META.apiVersion}/${META.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${META.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(META.timeoutMs || 20000),
    });
    if (resp.ok) enviados++;
  }
  return { ok: enviados === escolha.destinos.length, enviados, destinos: escolha.destinos.length, modoTeste: META.modoTeste === true };
}

// Para o recebedor de cobrança: a função de envio quando ligado; null quando desligado.
const gatilho = () => (CONFIG.ativo ? enviarAvisoFinanceiroWhatsApp : null);

module.exports = { CONFIG, statusFinanceiro, montarPayloadFinanceiro, enviarAvisoFinanceiroWhatsApp, gatilho };
