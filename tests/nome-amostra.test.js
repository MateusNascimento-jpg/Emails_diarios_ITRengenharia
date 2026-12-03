'use strict';
// "Nome Amostra" (tabela Amostras) no e-mail e no WhatsApp, como no Portal.
// O ID continua nas chaves internas para amostras de mesmo nome não se juntarem.
const test = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, { AIRTABLE_TOKEN: 'teste', AIRTABLE_BASE_ID: 'appTESTE', AIRTABLE_MAX_TENTATIVAS: '1' });
const { carregarNomesAmostras } = require('../airtable');
const { montarEmailDaOS } = require('../email_template');
const { itensDaOS, detalhesEmBlocos } = require('../whatsapp_template');

const linha = (amostra, amostraNome) => ({ amostra, amostraNome, ensaioNome: 'CBR', status: 'Enviado ao Cliente' });
const ordem = { osId: 'os-1', osNome: 'OS 1', linhas: [linha('26-0504', 'Jazida 1'), linha('26-0505', 'Jazida 1'), linha('26-0506', '')] };

test('e-mail mostra o Nome Amostra; sem nome, o ID', () => {
    const cliente = { clienteNome: 'Cliente A', cnpj: '11222333000181', siglaCliente: 'ABC', emails: ['a@empresa.com.br'], emailPrincipal: 'a@empresa.com.br' };
    const { html, texto } = montarEmailDaOS(cliente, ordem);
    assert.equal(html.split('>Jazida 1</td>').length - 1, 2, 'duas amostras de mesmo nome, duas linhas');
    assert.match(html, />26-0506<\/td>/);
    assert.doesNotMatch(html + texto, /26-0504|26-0505/);
    assert.equal(texto.split('- Amostra Jazida 1 |').length - 1, 2);
    assert.match(texto, /- Amostra 26-0506 \|/);
});

test('WhatsApp mostra o Nome Amostra e não junta amostras de mesmo nome', () => {
    const itens = itensDaOS(ordem);
    assert.deepEqual(itens.map(i => [i.amostraId, i.amostra]).sort(),
        [['26-0504', 'Jazida 1'], ['26-0505', 'Jazida 1'], ['26-0506', '26-0506']]);
    const texto = detalhesEmBlocos(itens);
    assert.equal(texto.split('Amostra:* Jazida 1').length - 1, 2);
    assert.doesNotMatch(texto, /26-0504|26-0505/);
});

test('carregarNomesAmostras lê só amostras com nome; falha devolve mapa vazio', async () => {
    const anterior = global.fetch;
    const urls = [];
    try {
        global.fetch = async url => {
            urls.push(new URL(String(url)));
            const pagina = urls.length === 1
                ? { records: [{ id: 'recA', fields: { 'ID Amostra': '26-0504', 'Nome Amostra': ' Jazida 1 ' } }], offset: 'p2' }
                : { records: [{ id: 'recB', fields: { 'ID Amostra': '26-0505', 'Nome Amostra': 'Jazida 2' } }] };
            return new Response(JSON.stringify(pagina), { status: 200, headers: { 'content-type': 'application/json' } });
        };
        const nomes = await carregarNomesAmostras();
        assert.deepEqual([...nomes], [['recA', { id: '26-0504', nome: 'Jazida 1' }], ['recB', { id: '26-0505', nome: 'Jazida 2' }]]);
        assert.match(urls[0].pathname, /\/appTESTE\/Amostras$/);
        assert.equal(urls[0].searchParams.get('filterByFormula'), "{Nome Amostra}!=''");
        assert.equal(urls[1].searchParams.get('offset'), 'p2');

        global.fetch = async () => new Response('{"error":"falha"}', { status: 500 });
        const aviso = console.warn;
        console.warn = () => {};
        try { assert.equal((await carregarNomesAmostras()).size, 0); } finally { console.warn = aviso; }
    } finally { global.fetch = anterior; }
});
