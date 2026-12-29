// V1-116 (#360): criar um perfil de agente (.md) pelo Elenco. Validação e montagem puras; a gravação recebe as pastas-base por
// parâmetro (o servidor passa a pasta do projeto, de launchCwd, e a do usuário; o teste passa pastas temporárias).
// Nada aqui aceita caminho vindo do cliente: só `onde` ('projeto' | 'usuario') e o nome validado. Toda recusa volta como
// { status, codigo, params } (código do catálogo de server/mensagens.mjs), sem o conteúdo digitado.
import crypto from 'node:crypto'
import fsPadrao from 'node:fs'
import path from 'node:path'
import { acharRegras } from './segredos.mjs'

export const FERRAMENTAS = Object.freeze(['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebFetch', 'WebSearch', 'NotebookEdit'])
export const MODELOS = Object.freeze(['haiku', 'sonnet', 'opus', 'fable', 'inherit'])
export const ESFORCOS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']) // V1-166 (#484)
export const ONDE = Object.freeze(['projeto', 'usuario'])
export const MAX_ARQUIVO = 8 * 1024
export const MAX_DESCRICAO = 300
export const MAX_TURNOS = 100
export const CAMPOS_DE_CAMINHO = Object.freeze(['cwd', 'path', 'folder', 'dir'])
const CAMPOS = ['project', 'onde', 'name', 'description', 'model', 'effort', 'tools', 'maxTurns', 'body']
const NOME_RE = /^[a-z][a-z0-9-]{1,40}$/
const NOMES_DO_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/
// controle (C0, DEL, C1), separadores de linha/parágrafo, BOM, não caracteres e metade solta de par substituto
const RUIM_NA_LINHA = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff\p{Surrogate}]/u
const RUIM_NO_CORPO = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ufeff\ufffe\uffff\p{Surrogate}]/u // permite \t e \n

const recusa = (codigo, status = 400, params) => ({ status, codigo, ...(params ? { params } : {}) })

// { perfil } já saneado, ou a recusa. `extras`: campos aceitos além dos do formulário (a confirmação leva `previa`).
export function validarPerfil(pedido, extras = []) {
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return recusa('geral.corpo-invalido')
  for (const k of CAMPOS_DE_CAMINHO) if (Object.hasOwn(pedido, k)) return recusa('lancador.pasta-nao-aceita', 400, { campo: k })
  for (const k of Object.keys(pedido)) if (!CAMPOS.includes(k) && !extras.includes(k)) return recusa('geral.perfil-campo-desconhecido')
  const { onde, name, model } = pedido
  if (!ONDE.includes(onde)) return recusa('geral.perfil-onde')
  if (typeof name !== 'string' || !NOME_RE.test(name)) return recusa('geral.perfil-nome')
  if (NOMES_DO_WINDOWS.test(name)) return recusa('geral.perfil-nome-reservado')
  if (typeof pedido.description !== 'string' || RUIM_NA_LINHA.test(pedido.description)) return recusa('geral.perfil-descricao')
  const description = pedido.description.trim()
  if (!description || [...description].length > MAX_DESCRICAO) return recusa('geral.perfil-descricao')
  if (!MODELOS.includes(model)) return recusa('geral.perfil-modelo')
  // esforço: null/ausente = segue a sessão (a linha `effort` é omitida)
  const effort = pedido.effort === undefined ? null : pedido.effort
  if (effort !== null && !ESFORCOS.includes(effort)) return recusa('geral.perfil-esforco')
  // ferramentas: null/ausente = herda todas (a linha `tools` é omitida); lista vazia é recusada, para herdar nunca ser acidente
  let tools = null
  if (pedido.tools !== undefined && pedido.tools !== null) {
    const l = pedido.tools
    if (!Array.isArray(l) || !l.length || new Set(l).size !== l.length || !l.every((t) => FERRAMENTAS.includes(t))) return recusa('geral.perfil-ferramentas')
    tools = [...l]
  }
  let maxTurns = null
  if (pedido.maxTurns !== undefined && pedido.maxTurns !== null) {
    maxTurns = pedido.maxTurns
    if (!Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > MAX_TURNOS) return recusa('geral.perfil-turnos')
  }
  if (typeof pedido.body !== 'string') return recusa('geral.perfil-corpo')
  const body = pedido.body.replace(/\r\n?/g, '\n').replace(/^\n+/, '').trimEnd()
  if (!body.trim() || RUIM_NO_CORPO.test(body)) return recusa('geral.perfil-corpo')
  return { perfil: { onde, name, description, model, effort, tools, maxTurns, body } }
}

// Aspas simples do YAML: dentro delas só a própria aspa tem escape (''), então `:`, `#`, `"`, `\` e `---` ficam como são.
const aspas = (s) => `'${s.replace(/'/g, "''")}'`

export function montarArquivo(p) {
  const linhas = ['---', `name: ${aspas(p.name)}`, `description: ${aspas(p.description)}`]
  if (p.tools) linhas.push(`tools: ${p.tools.join(', ')}`)
  linhas.push(`model: ${p.model}`)
  if (p.effort) linhas.push(`effort: ${p.effort}`)
  if (p.maxTurns !== null) linhas.push(`maxTurns: ${p.maxTurns}`)
  return `${linhas.join('\n')}\n---\n\n${p.body}\n`
}

// O que a confirmação tem de repetir: o lugar e o texto mostrados.
export const hashDaPrevia = (caminho, texto) => crypto.createHash('sha256').update(JSON.stringify([caminho, texto])).digest('hex')

const lstat = (fs, f) => { try { return fs.lstatSync(f) } catch (e) { if (e.code === 'ENOENT') return null; throw e } }
const comparavel = (p) => (process.platform === 'win32' ? p.toLowerCase() : p)
// o realpath da pasta final tem de ser <realpath da base>/.claude/agents
const dentro = (fs, base, pasta) => comparavel(path.relative(fs.realpathSync(base), fs.realpathSync(pasta))) === comparavel(path.join('.claude', 'agents'))

// Confere o destino sem criar nada: { pasta, caminho, existe } ou a recusa (link/junção em .claude, agents ou no arquivo).
function conferirDestino(fs, base, arquivo) {
  let pasta = base
  try {
    if (!fs.statSync(base).isDirectory()) return recusa('geral.perfil-pasta', 409)
    let faltou = false
    for (const seg of ['.claude', 'agents']) {
      pasta = path.join(pasta, seg)
      if (faltou) continue
      const st = lstat(fs, pasta)
      if (!st) { faltou = true; continue }
      if (st.isSymbolicLink()) return recusa('geral.perfil-link', 409)
      if (!st.isDirectory()) return recusa('geral.perfil-pasta', 409)
    }
    const caminho = path.join(pasta, arquivo)
    if (faltou) return { pasta, caminho, existe: false }
    if (!dentro(fs, base, pasta)) return recusa('geral.perfil-fora', 409)
    const st = lstat(fs, caminho)
    if (st && st.isSymbolicLink()) return recusa('geral.perfil-link', 409)
    return { pasta, caminho, existe: !!st }
  } catch {
    return recusa('geral.perfil-pasta', 409)
  }
}

// Prévia: valida, monta, confere o destino. `bases` = { projeto, usuario } (pastas absolutas; projeto pode faltar).
// Devolve { perfil, texto, pasta, caminho, existe, previa, avisos: [{ codigo, params }] } ou a recusa. Nunca grava.
export function prepararPerfil(pedido, bases, { fs = fsPadrao, extras = [] } = {}) {
  const v = validarPerfil(pedido, extras)
  if (v.codigo) return v
  const { perfil } = v
  const digitado = [perfil.name, perfil.description, perfil.body].join('\n')
  const [segredo] = acharRegras(digitado, 'segredo')
  if (segredo) return recusa('geral.perfil-segredo', 400, { tipo: { codigo: `geral.perfil-tipo-${segredo[3]}` } })
  const texto = montarArquivo(perfil)
  if (Buffer.byteLength(texto, 'utf8') > MAX_ARQUIVO) return recusa('geral.perfil-grande')
  const base = bases && bases[perfil.onde]
  if (!base || !path.isAbsolute(base)) return recusa('lancador.projeto-desconhecido')
  const d = conferirDestino(fs, path.resolve(base), `${perfil.name}.md`)
  if (d.codigo) return d
  const avisos = acharRegras(digitado, 'pessoal').map((r) => ({ codigo: 'geral.perfil-aviso-pessoal', params: { tipo: { codigo: `geral.perfil-tipo-${r[3]}` } } }))
  if (perfil.onde === 'projeto' && /\/\.claude\/worktrees\//i.test(path.resolve(base).replace(/\\/g, '/') + '/')) avisos.push({ codigo: 'geral.perfil-aviso-worktree' })
  return { perfil, texto, pasta: d.pasta, caminho: d.caminho, existe: d.existe, previa: hashDaPrevia(d.caminho, texto), avisos }
}

// Gravação: revalida tudo, remonta caminho e texto, só grava se o hash da prévia bater e nunca sobrescreve (`wx`).
// Devolve { ok, perfil, caminho } ou a recusa. `fs` só é trocado em teste.
export function gravarPerfil(pedido, bases, { fs = fsPadrao } = {}) {
  const r = prepararPerfil(pedido, bases, { fs, extras: ['previa'] })
  if (r.codigo) return r
  if (typeof pedido.previa !== 'string' || !/^[0-9a-f]{64}$/.test(pedido.previa)) return recusa('geral.perfil-sem-previa')
  if (pedido.previa !== r.previa) return recusa('geral.perfil-previa-mudou', 409)
  const base = path.resolve(bases[r.perfil.onde])
  let fd = null
  try {
    // uma pasta por vez, conferindo antes e depois de criar que não é link nem junção
    let pasta = base
    for (const seg of ['.claude', 'agents']) {
      pasta = path.join(pasta, seg)
      let st = lstat(fs, pasta)
      if (!st) {
        try { fs.mkdirSync(pasta) } catch (e) { if (e.code !== 'EEXIST') throw e }
        st = lstat(fs, pasta)
      }
      if (!st || st.isSymbolicLink()) return recusa('geral.perfil-link', 409)
      if (!st.isDirectory()) return recusa('geral.perfil-pasta', 409)
    }
    if (!dentro(fs, base, pasta)) return recusa('geral.perfil-fora', 409)
    try { fd = fs.openSync(r.caminho, 'wx') } catch (e) {
      if (e.code === 'EEXIST') return recusa('geral.perfil-existe', 409)
      throw e
    }
    fs.writeFileSync(fd, r.texto, 'utf8')
    fs.closeSync(fd)
    return { ok: true, perfil: r.perfil, caminho: r.caminho }
  } catch {
    // só apaga o arquivo que esta chamada criou
    if (fd !== null) {
      try { fs.closeSync(fd) } catch {}
      try { fs.unlinkSync(r.caminho) } catch {}
    }
    return recusa('geral.perfil-gravar', 500)
  }
}

// ---------- V1-166 (#484): modelo e esforço de um perfil que já existe ----------
// Só as linhas `model` e `effort` do frontmatter mudam; o resto fica byte a byte. Por isso o arquivo é tratado em latin1 (um caractere por
// byte, ida e volta exata, mesmo com UTF-8 inválido). O cliente manda lugar, nome e valores; o caminho é sempre achado aqui.
export const MAX_EDITAR = 1024 * 1024
const MAX_LISTAR = 1000
const CAMPOS_DO_MODELO = ['project', 'onde', 'name', 'model', 'effort']
const NOME_NO_ELENCO = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/
const ARQUIVO_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.md$/ // o mesmo do plugin (listCast)
const BOM = '\u00ef\u00bb\u00bf' // o BOM de UTF-8 lido em latin1
// campo: valor simples (com ou sem aspas) e comentário opcional: [1] até o valor, [2] valor, [3] espaço e comentário
const CAMPO_SIMPLES = /^([A-Za-z_][\w-]*[ \t]*:[ \t]*)("[^"\\]*"|'[^']*'|[A-Za-z0-9][^\s#"']*|)([ \t]*|[ \t]+#.*)$/

// { linhas: [{ t, eol }], fim } (linhas do frontmatter em 1..fim-1) ou null se o formato não é o esperado
function lerFrontmatter(bruto) {
  const linhas = [...bruto.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)].map((m) => ({ t: m[1], eol: m[2] }))
  const abre = linhas[0].t.startsWith(BOM) ? linhas[0].t.slice(BOM.length) : linhas[0].t
  if (!/^---[ \t]*$/.test(abre)) return null
  const fim = linhas.findIndex((l, i) => i > 0 && /^---[ \t]*$/.test(l.t))
  if (fim < 0) return null
  // linha sem recuo que não é campo, item de lista nem comentário: não arrisca (mapa em chaves, texto solto, documento quebrado)
  for (let i = 1; i < fim; i++) if (/^[^\s]/.test(linhas[i].t) && !/^([A-Za-z_][\w-]*[ \t]*:([ \t]|$)|-([ \t]|$)|#)/.test(linhas[i].t)) return null
  return { linhas, fim }
}
// Acha a linha de um campo: { i, m } | { i: -1 } (não tem) | null (repetido, em bloco ou com continuação: não mexe)
function acharCampo({ linhas, fim }, campo) {
  const is = []
  for (let i = 1; i < fim; i++) if (new RegExp('^' + campo + '[ \\t]*:').test(linhas[i].t)) is.push(i)
  if (!is.length) return { i: -1 }
  const m = is.length === 1 && CAMPO_SIMPLES.exec(linhas[is[0]].t)
  if (!m) return null
  // o valor segue na linha de baixo (recuo) ou é uma lista
  let j = is[0] + 1
  while (j < fim && /^[ \t]*$/.test(linhas[j].t)) j++
  if (j < fim && (/^[ \t]+[^\s#]/.test(linhas[j].t) || /^-([ \t]|$)/.test(linhas[j].t))) return null
  return { i: is[0], m }
}
const semAspas = (v) => (/^(["']).*\1$/.test(v) && v.length > 1 ? v.slice(1, -1) : v)
const valorDe = (c) => (c && c.i >= 0 ? semAspas(c.m[2]) : '')

// Troca os campos pedidos: valores = { model?, effort? }, null = tirar a linha. Campo ausente não é tocado.
// Devolve { texto, antes, depois, model, effort } (antes e depois: só as linhas que mudam, sem o fim de linha) ou null.
export function trocarCampos(bruto, valores) {
  const fm = lerFrontmatter(bruto)
  if (!fm) return null
  const antes = [], depois = [], final = {}
  for (const campo of ['model', 'effort']) {
    const c = acharCampo(fm, campo)
    const pedido = Object.hasOwn(valores, campo)
    if (!c) return null
    const novo = valores[campo]
    if (!pedido || (novo === null ? c.i < 0 : valorDe(c) === novo)) { final[campo] = valorDe(c); continue } // igual: a linha nem é reescrita
    final[campo] = novo || ''
    if (c.i >= 0) antes.push(fm.linhas[c.i].t)
    if (novo === null) { fm.linhas.splice(c.i, 1); fm.fim--; continue }
    if (c.i >= 0) fm.linhas[c.i].t = c.m[1].replace(/:$/, ': ') + novo + c.m[3]
    else { fm.linhas.splice(fm.fim, 0, { t: campo + ': ' + novo, eol: fm.linhas[0].eol }); c.i = fm.fim++ }
    depois.push(fm.linhas[c.i].t)
  }
  return { texto: fm.linhas.map((l) => l.t + l.eol).join(''), antes, depois, ...final }
}

function nomeNoArquivo(bruto, arquivo) {
  const fm = lerFrontmatter(bruto)
  return (fm && valorDe(acharCampo(fm, 'name'))) || arquivo.replace(/\.md$/i, '')
}

export function validarModelo(pedido, extras = []) {
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return recusa('geral.corpo-invalido')
  for (const k of CAMPOS_DE_CAMINHO) if (Object.hasOwn(pedido, k)) return recusa('lancador.pasta-nao-aceita', 400, { campo: k })
  for (const k of Object.keys(pedido)) if (!CAMPOS_DO_MODELO.includes(k) && !extras.includes(k)) return recusa('geral.perfil-campo-desconhecido')
  if (pedido.onde === 'plugin' || pedido.onde === 'plugin-terceiro') return recusa('geral.perfil-de-plugin', 403)
  if (!ONDE.includes(pedido.onde)) return recusa('geral.perfil-onde')
  if (typeof pedido.name !== 'string' || !NOME_NO_ELENCO.test(pedido.name)) return recusa('geral.perfil-nao-achado', 404)
  const valores = {}
  if (Object.hasOwn(pedido, 'model')) {
    if (pedido.model !== null && (pedido.model === 'inherit' || !MODELOS.includes(pedido.model))) return recusa('geral.perfil-modelo')
    valores.model = pedido.model
  }
  if (Object.hasOwn(pedido, 'effort')) {
    if (pedido.effort !== null && !ESFORCOS.includes(pedido.effort)) return recusa('geral.perfil-esforco')
    valores.effort = pedido.effort
  }
  return { onde: pedido.onde, name: pedido.name, valores }
}

// Acha o arquivo do perfil pelo nome (o campo name; sem ele, o nome do arquivo), só no nível de topo da pasta agents.
function acharArquivo(fs, base, nome) {
  const d = conferirDestino(fs, base, nome.replace(/[^A-Za-z0-9._-]/g, '_') + '.md') // só confere as pastas e o arquivo de mesmo nome
  if (d.codigo) return d
  try {
    if (!lstat(fs, d.pasta)) return recusa('geral.perfil-nao-achado', 404)
    const achados = []
    const nomes = fs.readdirSync(d.pasta, { withFileTypes: true }).filter((e) => e.isFile() && ARQUIVO_RE.test(e.name)).map((e) => e.name).sort().slice(0, MAX_LISTAR)
    for (const arquivo of nomes) {
      const caminho = path.join(d.pasta, arquivo)
      if (fs.lstatSync(caminho).size > MAX_EDITAR) continue
      const bruto = fs.readFileSync(caminho).toString('latin1')
      if (nomeNoArquivo(bruto, arquivo) === nome) achados.push({ arquivo, caminho, bruto })
    }
    if (!achados.length) return recusa('geral.perfil-nao-achado', 404)
    return achados.length > 1 ? recusa('geral.perfil-repetido', 409) : achados[0]
  } catch {
    return recusa('geral.perfil-pasta', 409)
  }
}

const sha = (s) => crypto.createHash('sha256').update(s, 'latin1').digest('hex')

// Prévia: nunca grava. { onde, name, arquivo, caminho, bruto, texto, antes, depois, model, effort, previa } ou a recusa.
export function prepararModelo(pedido, bases, { fs = fsPadrao, extras = [] } = {}) {
  const v = validarModelo(pedido, extras)
  if (v.codigo) return v
  const base = bases && bases[v.onde]
  if (!base || !path.isAbsolute(base)) return recusa('lancador.projeto-desconhecido')
  const a = acharArquivo(fs, path.resolve(base), v.name)
  if (a.codigo) return a
  const t = trocarCampos(a.bruto, v.valores)
  if (!t) return recusa('geral.perfil-formato', 409)
  return { onde: v.onde, name: v.name, ...a, ...t, previa: hashDaPrevia(a.caminho, sha(a.bruto) + ':' + sha(t.texto)) }
}

// Gravação: refaz a prévia, exige o mesmo hash (senão 409) e troca o arquivo de uma vez: temporário na mesma pasta, última
// conferência dos bytes e rename. Sem mudança não escreve. Devolve { ok, ... } ou a recusa.
export function gravarModelo(pedido, bases, { fs = fsPadrao } = {}) {
  const r = prepararModelo(pedido, bases, { fs, extras: ['previa'] })
  if (r.codigo) return r
  if (typeof pedido.previa !== 'string' || !/^[0-9a-f]{64}$/.test(pedido.previa)) return recusa('geral.perfil-sem-previa')
  if (pedido.previa !== r.previa) return recusa('geral.perfil-arquivo-mudou', 409)
  if (r.texto === r.bruto) return { ok: true, ...r }
  const tmp = path.join(path.dirname(r.caminho), '.' + r.arquivo + '.' + crypto.randomBytes(6).toString('hex') + '.tmp') // não termina em .md: o Claude Code não o lê
  let fd = null, criado = false
  try {
    const modo = fs.lstatSync(r.caminho).mode & 0o777
    fd = fs.openSync(tmp, 'wx', modo); criado = true
    fs.writeFileSync(fd, Buffer.from(r.texto, 'latin1'))
    fs.fsyncSync(fd)
    fs.closeSync(fd); fd = null
    fs.chmodSync(tmp, modo)
    const d = conferirDestino(fs, path.resolve(bases[r.onde]), r.arquivo)
    const falha = d.codigo ? d : !d.existe || fs.readFileSync(r.caminho).toString('latin1') !== r.bruto ? recusa('geral.perfil-arquivo-mudou', 409) : null
    if (falha) { fs.unlinkSync(tmp); return falha }
    fs.renameSync(tmp, r.caminho)
    return { ok: true, ...r }
  } catch {
    if (fd !== null) try { fs.closeSync(fd) } catch {}
    if (criado) try { fs.unlinkSync(tmp) } catch {}
    return recusa('geral.perfil-gravar', 500)
  }
}
