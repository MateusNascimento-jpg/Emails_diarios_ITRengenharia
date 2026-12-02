'use strict';

// emails() lê o campo de e-mail do cadastro (Airtable) do jeito que a equipe
// digita: vários separadores, "Nome <email>" e texto em volta. Mesmo arquivo e
// mesmo teste no Portal e no serviço de e-mails. A regra de senha não muda.

const test = require('node:test');
const assert = require('node:assert/strict');
const { emails, senhaGerada } = require('../lib/portal-access');

test('emails(): aceita os separadores e formatos digitados no cadastro', () => {
    for (const [entrada, esperado] of [
        ['a@x.com; b@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com, b@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com\r\nb@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com / b@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com/b@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com|b@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com b@y.com', ['a@x.com', 'b@y.com']],
        ['a@x.com e b@y.com', ['a@x.com', 'b@y.com']],
        ['Fulano <a@x.com>, Beltrana <b@y.com.br>', ['a@x.com', 'b@y.com.br']],
        ['mailto:a@x.com', ['a@x.com']],
        ['Contato: a@x.com.', ['a@x.com']],
        ['a@x.com​', ['a@x.com']],
        ['A@X.COM; a@x.com', ['a@x.com']],
        [['a@x.com', ['b@y.com; a@x.com']], ['a@x.com', 'b@y.com']],
        ["o'brien@x.com", ["o'brien@x.com"]],
    ]) assert.deepEqual(emails(entrada), esperado, JSON.stringify(entrada));
});

test('emails(): nunca recorta um endereço (com acento continua inteiro, como antes)', () => {
    assert.deepEqual(emails('joão.silva@empresa.com.br'), ['joão.silva@empresa.com.br']);
    assert.deepEqual(emails('Joãojoao@x.com'), ['joãojoao@x.com'], 'texto colado não vira o@x.com');
});

test('emails(): texto sem e-mail válido não vira destinatário', () => {
    for (const entrada of [null, undefined, '', '   ', 'inválido', 'a@x', '@x.com', 'a@.com', 'telefone 11 99999-0000', [], [null, '']]) {
        assert.deepEqual(emails(entrada), [], JSON.stringify(entrada));
    }
    assert.deepEqual(emails(`${'a'.repeat(250)}@x.com`), [], 'acima de 254 caracteres');
});

test('regra da senha gerada continua a mesma', () => {
    assert.equal(senhaGerada(' ITR ', '12.345.678/0001-90'), 'ITR123456');
    assert.equal(senhaGerada('', '12345678000190'), null);
});
