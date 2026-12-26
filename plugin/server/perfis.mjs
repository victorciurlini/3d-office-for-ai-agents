// V1-116 (#360): criar um perfil de agente (.md) pelo Elenco. Validação e montagem puras; a gravação recebe as pastas-base por
// parâmetro (o servidor passa a pasta do projeto, de launchCwd, e a do usuário; o teste passa pastas temporárias).
// Nada aqui aceita caminho vindo do cliente: só `onde` ('projeto' | 'usuario') e o nome validado. Toda recusa volta como
// { status, codigo, params } (código do catálogo de server/mensagens.mjs), sem o conteúdo digitado.
import crypto from 'node:crypto'
import fsPadrao from 'node:fs'
import path from 'node:path'
import { acharRegras } from './segredos.mjs'

export const FERRAMENTAS = Object.freeze(['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebFetch', 'WebSearch', 'NotebookEdit'])
export const MODELOS = Object.freeze(['haiku', 'sonnet', 'opus', 'inherit'])
export const ONDE = Object.freeze(['projeto', 'usuario'])
export const MAX_ARQUIVO = 8 * 1024
export const MAX_DESCRICAO = 300
export const MAX_TURNOS = 100
export const CAMPOS_DE_CAMINHO = Object.freeze(['cwd', 'path', 'folder', 'dir'])
const CAMPOS = ['project', 'onde', 'name', 'description', 'model', 'tools', 'maxTurns', 'body']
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
  return { perfil: { onde, name, description, model, tools, maxTurns, body } }
}

// Aspas simples do YAML: dentro delas só a própria aspa tem escape (''), então `:`, `#`, `"`, `\` e `---` ficam como são.
const aspas = (s) => `'${s.replace(/'/g, "''")}'`

export function montarArquivo(p) {
  const linhas = ['---', `name: ${aspas(p.name)}`, `description: ${aspas(p.description)}`]
  if (p.tools) linhas.push(`tools: ${p.tools.join(', ')}`)
  linhas.push(`model: ${p.model}`)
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
function conferirDestino(fs, base, nome) {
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
    const caminho = path.join(pasta, `${nome}.md`)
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
  const d = conferirDestino(fs, path.resolve(base), perfil.name)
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
