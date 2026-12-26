// V1-116 (#360): regras de segredo e de dado pessoal, usadas pela varredura do repositório (tools/scan-secrets.mjs) e pela
// criação de perfil (server/perfis.mjs). Cada regra: [tipo, expressão, classe, id]. `segredo` (chave, token, PEM, JWT, atribuição)
// bloqueia o perfil; `pessoal` (e-mail, caminho, URL interna) só avisa. Quem usa informa o tipo, nunca o valor encontrado.
export const REGRAS = Object.freeze([
  ['chave estilo sk-', /\bsk-[A-Za-z0-9_-]{20,}/, 'segredo', 'chave-sk'],
  ['token GitHub ghp_/gho_/ghs_', /\bgh[posru]_[A-Za-z0-9]{30,}/, 'segredo', 'github'],
  ['token GitHub github_pat_', /\bgithub_pat_[A-Za-z0-9_]{20,}/, 'segredo', 'github-pat'],
  ['token Slack xox', /\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'segredo', 'slack'],
  ['chave AWS AKIA', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/, 'segredo', 'aws'],
  ['chave privada PEM', /-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'segredo', 'pem'],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./, 'segredo', 'jwt'],
  ['atribuição token/secret/key com valor longo', /\b(token|secret|api[_-]?key|apikey|password|senha)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/=_-]{24,}["']/i, 'segredo', 'atribuicao'],
  ['e-mail', /\b[A-Za-z0-9._%+-]+@(?!(?:example\.(?:com|org)|users\.noreply\.github\.com)\b)[A-Za-z0-9-]+\.[A-Za-z]{2,}\b/, 'pessoal', 'email'],
  ['caminho pessoal Windows', /\b[A-Za-z]:[\\/]+Users[\\/]+(?!<|\.|Public\b|Default\b|%|\$|\{|nome\b|voce\b|usuario\b|user\b|you\b|x\b)[^\/\s"'`]+/i, 'pessoal', 'caminho-windows'],
  ['caminho pessoal macOS', /\/Users\/(?!<|Public\b|Shared\b|nome\b|voce\b|usuario\b|user\b|you\b|x\b)[A-Za-z0-9._-]+\//, 'pessoal', 'caminho-macos'],
  ['caminho pessoal Linux', /\/home\/(?!<|nome\b|voce\b|usuario\b|user\b|you\b|x\b)[A-Za-z0-9._-]+\//, 'pessoal', 'caminho-linux'],
  ['URL interna', /https?:\/\/(?:[A-Za-z0-9-]+\.)*(?:internal|corp|intranet|local|lan)\b[^\s"']*/i, 'pessoal', 'url-interna'],
  ['URL com IP privado', /https?:\/\/(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)/, 'pessoal', 'ip-privado'],
])

// Regras de uma classe que casam alguma linha do texto (a varredura também é por linha). Devolve as regras, sem o trecho.
export function acharRegras(texto, classe) {
  const linhas = String(texto).split(/\r?\n/)
  return REGRAS.filter(([, re, c]) => c === classe && linhas.some((l) => re.test(l)))
}
