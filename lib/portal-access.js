"use strict";
// Contrato idêntico nos dois serviços: sigla sem espaços nas pontas + 6 dígitos.
function documento(value) { return String(value || '').replace(/\D/g, ''); }
function senhaGerada(sigla, cnpj) {
  const s = String(sigla ?? '').trim();
  const d = documento(cnpj);
  if (!s || s.length > 64 || /[\r\n\t]/.test(s) || d.length !== 14) return null;
  return s + d.slice(0, 6);
}
// Lê o texto do cadastro como a equipe digita: e-mails separados por ; , / | espaço,
// quebra de linha ou " e ", ou no formato "Nome <email>". Cada pedaço precisa ser um
// e-mail inteiro: nada é recortado, para nunca virar o endereço de outra pessoa.
const SEPARADORES = /[\s;,/|<>()[\]"​-‍﻿]+/u;
const EMAIL = /^[\p{L}\p{N}.!#$%&'*+=?^_`{}~-]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}$/u;
function emails(value) {
  return [...new Set((Array.isArray(value) ? value.flat(Infinity) : [value])
    .flatMap(v => String(v || '').split(SEPARADORES))
    .map(v => v.replace(/^mailto:/i, '').replace(/\.+$/, '').toLowerCase())
    .filter(v => v.length <= 254 && EMAIL.test(v)))];
}
function campoSigla(env = process.env) {
  const fields = ['AIRTABLE_CLIENT_SIGLA_FIELD', 'AIRTABLE_CLIENT_ACRONYM_FIELD', 'AIRTABLE_CAMPO_SIGLA_CLIENTE']
    .map(k => String(env[k] || '').trim()).filter(Boolean);
  if (new Set(fields).size > 1) throw new Error('Campos de sigla divergentes no ambiente; use AIRTABLE_CLIENT_SIGLA_FIELD.');
  if (env.PORTAL_ACCESS_CNPJ_DIGITS && String(env.PORTAL_ACCESS_CNPJ_DIGITS).trim() !== '6')
    throw new Error('Esta versão exige PORTAL_ACCESS_CNPJ_DIGITS=6 ou ausente.');
  return fields[0] || 'Sigla Cliente';
}
module.exports = { documento, senhaGerada, emails, campoSigla };
