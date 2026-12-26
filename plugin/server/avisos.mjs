// V1-176 (#494): aviso automático do app não é fala da pessoa. Cópia da regra de plugin/hooks/bridge.ts (`ehAvisoAutomatico`),
// para o plugin antigo que manda `source: 'user'`. As duas passam pela mesma tabela (plugin/tests/avisos-casos.ts): mude as duas.
// Só indexOf e varredura linear: o texto pode ser longo ou ter blocos que não fecham.

// A: o app sempre manda como mensagem própria: começar por um deles basta.
const PROPRIOS = ['side-sessions-event', 'ci-monitor-event', 'cross-session-message', 'agent-message']
// B: podem vir colados à fala da pessoa (mais os `local-command-*`): só valem se não sobrar texto dela.
const ANEXOS = ['system-reminder', 'task-notification']
const OUTRA_SESSAO = 'Another Claude session sent a message'
const CABECALHO = '[SYSTEM NOTIFICATION - NOT USER INPUT]'
const ESPACOS = ' \t\r\n\uFEFF'

const pula = (s, i) => { while (i < s.length && ESPACOS.includes(s[i])) i++; return i }
const fimDaLinha = (s, i) => { const n = s.indexOf('\n', i); return n < 0 ? s.length : n }
// nome da tag de abertura em s[i] ('' se não for uma); o nome tem de terminar em '>' ou espaço
function tag(s, i) {
  if (s[i] !== '<') return ''
  let j = i + 1
  while (j < s.length && j - i <= 40 && /[a-z0-9_-]/.test(s[j])) j++
  return j < s.length && (s[j] === '>' || ESPACOS.includes(s[j])) ? s.slice(i + 1, j) : ''
}
function proprio(s, i) {
  if (s.startsWith(OUTRA_SESSAO, i)) {
    let j = i + OUTRA_SESSAO.length
    if (s[j] === ':') j++
    j = pula(s, j)
    if (s[j] !== '<') j = pula(s, fimDaLinha(s, j))
    i = j
  }
  return PROPRIOS.includes(tag(s, i))
}

export function ehAvisoAutomatico(texto) {
  const s = typeof texto === 'string' ? texto : ''
  let i = pula(s, 0)
  let retirou = false
  while (i < s.length) {
    if (proprio(s, i)) return true
    if (s.startsWith(CABECALHO, i)) {
      let fim = fimDaLinha(s, i)
      if (s.slice(i + CABECALHO.length, fim).trim()) return false
      // as linhas de explicação, até a linha em branco ou o começo de uma tag
      while (fim < s.length) {
        const ini = fim + 1
        const prox = fimDaLinha(s, ini)
        const linha = s.slice(ini, prox).trim()
        if (!linha || linha[0] === '<') break
        fim = prox
      }
      i = pula(s, fim)
    } else {
      const nome = tag(s, i)
      if (!ANEXOS.includes(nome) && !nome.startsWith('local-command-')) return false
      const fecha = '</' + nome + '>'
      const f = s.indexOf(fecha, i)
      if (f < 0) return false
      i = pula(s, f + fecha.length)
    }
    retirou = true
  }
  return retirou
}
