// anexos.mjs — V1-215 (#562): guarda local de imagens (<pasta de dados>/anexos/), usada hoje pelas decisões e perguntas e pronta para o #553.
// Regras: o tipo vem do CONTEÚDO (nunca do nome nem do Content-Type; SVG fica fora); o nome do arquivo é sempre gerado aqui; só se lê o que
// este módulo gravou, pelo id; pasta 0700 e arquivos 0600; nada sai da máquina. Nenhum caminho, legenda ou conteúdo vai para log.
// Nome no disco: <id>.<marca do projeto>.<extensão>. A marca prende o anexo ao projeto que o enviou, também depois de um reinício.
// Vida: um anexo ligado a um dono (a pergunta aberta) nunca é apagado; ao soltar o dono, sai na hora; sem dono, sai depois de ttlMs.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { msg } from './mensagens.mjs'

export const ANEXO_MAX = 5 * 1024 * 1024 // por imagem
export const ANEXOS_POR_CARTAO = 6
export const ANEXOS_TOTAL_MAX = 200 * 1024 * 1024 // a pasta inteira
export const ANEXOS_QTD_MAX = 1000
export const ANEXO_TTL_MS = 3600 * 1000 // sem dono (enviado e nunca publicado)
const PARTES_MAX = 4, PARCIAIS_MAX = 8, PARCIAL_TTL_MS = 60 * 1000
export const TIPOS = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' })
const NOME = /^([0-9a-f]{32})\.([0-9a-f]{16})\.(png|jpg|gif|webp)$/
export const idDeAnexo = (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)

export class AnexoErro extends Error {
  constructor(code, m) { super(m.texto); this.code = code; this.msg = m }
}

// Assinatura do conteúdo -> extensão; null se não for uma das quatro.
export function detectarTipo(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null
  if (b.length >= 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && b.toString('latin1', 12, 16) === 'IHDR') return 'png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  const seis = b.toString('latin1', 0, 6)
  if (seis === 'GIF87a' || seis === 'GIF89a') return 'gif'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  return null
}

// Corpo binário com o limite conferido DURANTE a leitura (o Content-Length pode mentir ou faltar). Passou: descarta o que chega, para o
// cliente receber o 413, e corta a conexão se ele insistir.
export function lerCorpoBinario(req, max = ANEXO_MAX) {
  return new Promise((resolve, reject) => {
    let size = 0
    let chunks = []
    const grande = () => new AnexoErro(413, msg('anexo.grande', { max: Math.floor(ANEXO_MAX / 1048576) }))
    req.on('data', (c) => {
      size += c.length
      if (size <= max) return void chunks.push(c)
      chunks = []
      if (size > max * 4) { reject(grande()); req.destroy() }
    })
    req.on('end', () => (size > max ? reject(grande()) : resolve(Buffer.concat(chunks))))
    req.on('error', reject)
    req.on('close', () => reject(new AnexoErro(400, msg('anexo.vazio')))) // conexão cortada no meio; depois do `end` não tem efeito
  })
}

export function criarAnexos({ dir, ttlMs = ANEXO_TTL_MS, totalMax = ANEXOS_TOTAL_MAX, agora = Date.now }) {
  const itens = new Map() // id -> { marca, ext, size, em, dono }
  const parciais = new Map() // envio -> { marca, partes, bufs, size, exp }
  const marcaDe = (project) => crypto.createHash('sha256').update(String(project)).digest('hex').slice(0, 16)
  const arquivo = (id, x) => path.join(dir, `${id}.${x.marca}.${x.ext}`)
  const total = () => { let n = 0; for (const x of itens.values()) n += x.size; return n }

  function pasta() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const st = fs.lstatSync(dir)
    if (!st.isDirectory() || st.isSymbolicLink()) throw new AnexoErro(500, msg('anexo.gravar'))
    if (process.platform !== 'win32') try { fs.chmodSync(dir, 0o700) } catch {}
  }
  // true se o arquivo não existe mais; se o disco recusar, o item fica sem dono e a varredura tenta de novo
  function apagar(id) {
    const x = itens.get(id)
    if (!x) return true
    try { fs.unlinkSync(arquivo(id, x)) } catch (e) { if (e.code !== 'ENOENT') { x.dono = null; return false } }
    itens.delete(id)
    return true
  }
  // Na subida, com a porta já aberta: acha o que ficou no disco. Quem tem pergunta aberta é ligado de novo por `ligar`.
  function iniciar() {
    let nomes = []
    try { if (!fs.lstatSync(dir).isSymbolicLink()) nomes = fs.readdirSync(dir) } catch {}
    for (const nome of nomes) {
      const m = NOME.exec(nome)
      try {
        const st = fs.lstatSync(path.join(dir, nome))
        if (!st.isFile()) continue
        if (m) itens.set(m[1], { marca: m[2], ext: m[3], size: st.size, em: st.mtimeMs, dono: null })
        else if (/^[0-9a-f]{32}\.tmp$/.test(nome)) fs.unlinkSync(path.join(dir, nome)) // gravação interrompida
      } catch {}
    }
  }
  function varrer() {
    const t = agora()
    for (const [id, x] of [...itens]) if (!x.dono && t - x.em >= ttlMs) apagar(id)
    for (const [k, x] of [...parciais]) if (x.exp <= t) parciais.delete(k)
  }
  // Grava uma imagem inteira; devolve { id, tipo }.
  function guardar(project, buf) {
    if (!buf.length) throw new AnexoErro(400, msg('anexo.vazio'))
    if (buf.length > ANEXO_MAX) throw new AnexoErro(413, msg('anexo.grande', { max: Math.floor(ANEXO_MAX / 1048576) }))
    const ext = detectarTipo(buf)
    if (!ext) throw new AnexoErro(415, msg('anexo.tipo'))
    varrer()
    if (itens.size >= ANEXOS_QTD_MAX || total() + buf.length > totalMax) throw new AnexoErro(507, msg('anexo.cheio'))
    const id = crypto.randomBytes(16).toString('hex')
    const x = { marca: marcaDe(project), ext, size: buf.length, em: agora(), dono: null }
    const tmp = path.join(dir, `${id}.tmp`)
    try {
      pasta()
      fs.writeFileSync(tmp, buf, { mode: 0o600, flag: 'wx' })
      fs.renameSync(tmp, arquivo(id, x))
    } catch (e) {
      try { fs.unlinkSync(tmp) } catch {}
      throw e instanceof AnexoErro ? e : new AnexoErro(500, msg('anexo.gravar')) // sem o caminho do erro do sistema
    }
    itens.set(id, x)
    return { id, tipo: TIPOS[ext] }
  }
  // Envio em partes (o plugin manda no máximo 4 MiB por requisição). A 1a parte recebe o `envio`; a última grava a imagem.
  function receberParte(project, { parte, partes, envio }, buf) {
    if (partes === 1 && parte === 1) return guardar(project, buf)
    const invalida = () => new AnexoErro(400, msg('anexo.parte-invalida'))
    if (!Number.isInteger(parte) || !Number.isInteger(partes) || partes < 1 || partes > PARTES_MAX || parte < 1 || parte > partes || !buf.length) throw invalida()
    varrer()
    const marca = marcaDe(project)
    let k = envio
    if (parte === 1) {
      while (parciais.size >= PARCIAIS_MAX) parciais.delete(parciais.keys().next().value)
      k = crypto.randomBytes(16).toString('hex')
      parciais.set(k, { marca, partes, bufs: [], size: 0, exp: agora() + PARCIAL_TTL_MS })
    }
    const x = parciais.get(k)
    if (!x || x.marca !== marca || x.partes !== partes || x.bufs.length !== parte - 1) throw invalida()
    x.bufs.push(buf)
    x.size += buf.length
    if (x.size > ANEXO_MAX) { parciais.delete(k); throw new AnexoErro(413, msg('anexo.grande', { max: Math.floor(ANEXO_MAX / 1048576) })) }
    if (parte < partes) return { envio: k }
    parciais.delete(k)
    return guardar(project, Buffer.concat(x.bufs))
  }
  // Prende o anexo a um dono. Só do mesmo projeto e só se ainda não tem outro dono; devolve o tipo, ou null.
  function ligar(id, project, dono) {
    const x = idDeAnexo(id) ? itens.get(id) : null
    if (!x || x.marca !== marcaDe(project) || (x.dono && x.dono !== dono)) return null
    x.dono = dono
    return TIPOS[x.ext]
  }
  function soltar(dono) { for (const [id, x] of [...itens]) if (x.dono === dono) apagar(id) }
  async function ler(id) {
    const x = idDeAnexo(id) ? itens.get(id) : null
    if (!x) return null
    try { return { tipo: TIPOS[x.ext], dados: await fs.promises.readFile(arquivo(id, x)) } } catch { return null }
  }
  return { iniciar, varrer, guardar, receberParte, ligar, soltar, ler, quantos: () => itens.size }
}

// ---- imagens de uma pergunta ----
// Códigos que o cartão sabe explicar; qualquer outro vira 'falha'.
export const FALHAS_DE_IMAGEM = Object.freeze(['tipo', 'grande', 'nao-achei', 'link', 'caminho', 'cheio', 'demorou', 'excesso', 'sumiu', 'falha'])
const linha = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n) : '')
const soNome = (v) => linha(typeof v === 'string' ? v.split(/[\\/]/).pop() : '', 80) // defesa: nunca um caminho

// O que veio no POST vira a lista publicada: { id, tipo, legenda } ou { falha, legenda, nome } (`excesso` leva `quantos`).
// Imagem ruim nunca recusa a pergunta: vira aviso no lugar dela.
export function imagensDaPergunta(lista, { anexos, project, dono }) {
  if (!Array.isArray(lista)) return []
  const out = []
  let demais = 0
  for (const x of lista.slice(0, 50)) {
    if (!x || typeof x !== 'object') continue
    if (x.falha === 'excesso') { demais += Number.isInteger(x.quantos) && x.quantos > 0 ? Math.min(x.quantos, 99) : 1; continue }
    if (out.length >= ANEXOS_POR_CARTAO) { demais++; continue }
    const legenda = linha(x.legenda, 200), nome = soNome(x.nome)
    if (x.falha) { out.push({ falha: FALHAS_DE_IMAGEM.includes(x.falha) ? x.falha : 'falha', legenda, nome }); continue }
    const tipo = out.some((o) => o.id === x.id) ? null : anexos.ligar(x.id, project, dono)
    if (tipo) out.push({ id: x.id, tipo, legenda }); else out.push({ falha: 'sumiu', legenda, nome })
  }
  if (demais) out.push({ falha: 'excesso', legenda: '', nome: '', quantos: demais })
  return out
}
