// V1-215 (#562): imagens nas decisões e perguntas (PedirDecisao, PerguntarAoUsuario). O plugin lê o arquivo que o agente indicou e o manda
// ao servidor local antes de publicar; o cartão recebe só { id, legenda } ou { falha, legenda, nome }. O caminho nunca sai daqui: nem para o
// servidor, nem para o feed, nem para o log. Módulo puro: disco, rede e relógio chegam por `ApoioImagens` (testável sem `$`).
import { tr } from './idioma'

export const IMAGENS_MAX = 6
export const IMAGEM_BYTES_MAX = 5 * 1024 * 1024 // o mesmo limite do servidor (server/anexos.mjs)
const PARTE_BYTES = 3 * 1024 * 1024 // `$.fs.read` e o corpo do `$.http.fetch` vão até 4 MiB por vez
export const IMAGENS_PRAZO_MS = 8000 // soma de todas as tentativas: passou disso, a pergunta sai sem as que faltam
const EXTENSOES = /\.(png|jpe?g|gif|webp)$/i

export type ImagemPedida = { caminho: string; legenda: string }
export type ImagemPublicada = { id: string; legenda: string } | { falha: string; legenda: string; nome: string; quantos?: number }
export type ApoioImagens = {
  stat: (caminho: string) => Promise<{ kind: string; size: number; isLink?: boolean }>
  ler: (caminho: string, offset: number, length: number) => Promise<string> // base64
  enviar: (consulta: string, base64: string) => Promise<{ status: number; json: any }>
  prazo: (ms: number) => { fim: Promise<unknown>; cancelar: () => void }
  agora: () => number
}

export const imagensSchema = (): Record<string, unknown> => ({
  type: 'array',
  description: tr('Imagens para o usuário ver no próprio cartão do escritório antes de responder, sem ir ao app (opcional; até {max}, PNG, JPEG, GIF ou WebP de até 5 MB cada). Use sempre que a decisão depender de ver uma tela, um desenho ou um gráfico.', { max: IMAGENS_MAX }),
  items: {
    type: 'object',
    properties: {
      caminho: { type: 'string', description: tr('Caminho do arquivo nesta máquina, de preferência absoluto. Link simbólico e pasta de rede não são aceitos.') },
      legenda: { type: 'string', maxLength: 200, description: tr('O que a imagem mostra, em uma frase curta (vira também o texto alternativo).') },
    },
    required: ['caminho'],
  },
})

// Uma linha, sem caracteres de controle.
const linha = (v: unknown, n: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n) : '')
export const nomeDoArquivo = (caminho: string): string => linha(caminho.split(/[\\/]/).pop() ?? '', 80)

export function parseImagens(input: unknown): { imagens: ImagemPedida[]; demais: number } {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const todas: ImagemPedida[] = []
  for (const x of Array.isArray(i.imagens) ? i.imagens : []) {
    const o = (x && typeof x === 'object' ? x : { caminho: x }) as Record<string, unknown>
    const caminho = typeof o.caminho === 'string' ? o.caminho.trim() : ''
    if (caminho) todas.push({ caminho, legenda: linha(o.legenda, 200) })
  }
  return { imagens: todas.slice(0, IMAGENS_MAX), demais: Math.max(0, todas.length - IMAGENS_MAX) }
}

// Recusa sem tocar no disco: pasta de rede ou dispositivo (`\\srv\x`, `//srv/x`, `\\.\x`), fluxo alternativo do Windows e extensão que não é de imagem.
export function recusaPeloCaminho(caminho: string): string | null {
  if (/^[\\/]{2}/.test(caminho) || /^[a-z]:.*:/i.test(caminho) || /^[a-z][a-z0-9+.-]+:/i.test(caminho) || caminho.includes('\0')) return 'caminho'
  return EXTENSOES.test(caminho) ? null : 'tipo'
}

const FALHA_DO_STATUS: Record<number, string> = { 413: 'grande', 415: 'tipo', 507: 'cheio' }

export type EnvioDeImagens = {
  garantir: (projeto: string) => Promise<ImagemPublicada[]>
  situacao: () => { boas: number; pendentes: number; antigo: boolean; falhas: { nome: string; falha: string }[]; demais: number }
}

// Uma vez por pergunta, não por tentativa de publicar: o que já foi enviado guarda o id e não é mandado de novo. Só a queda do servidor
// deixa a imagem para a próxima tentativa; qualquer outra falha é definitiva e vira aviso no cartão.
export function prepararImagens(pedido: { imagens: ImagemPedida[]; demais: number }, apoio: ApoioImagens): EnvioDeImagens | null {
  if (!pedido.imagens.length) return null
  const estado: { id?: string; falha?: string }[] = pedido.imagens.map(() => ({}))
  let antigo = false // servidor sem a rota de imagens
  let parado = false
  let restante = IMAGENS_PRAZO_MS
  let emCurso: Promise<void> | null = null

  // true = pronta (ou falhou de vez); false = o servidor caiu, tentar depois
  async function uma(i: number, projeto: string): Promise<boolean> {
    const { caminho } = pedido.imagens[i]!
    const s = estado[i]!
    const falhou = (f: string): true => {
      s.falha = f
      return true
    }
    const recusa = recusaPeloCaminho(caminho)
    if (recusa) return falhou(recusa)
    let size = 0
    try {
      const st = await apoio.stat(caminho)
      if (st.isLink) return falhou('link')
      if (st.kind !== 'file') return falhou('nao-achei')
      size = st.size
    } catch {
      return falhou('nao-achei')
    }
    if (size > IMAGEM_BYTES_MAX) return falhou('grande')
    if (!(size > 0)) return falhou('tipo')
    const partes = Math.ceil(size / PARTE_BYTES)
    let envio = ''
    for (let parte = 1; parte <= partes; parte++) {
      if (parado) return false
      let base64: string
      try {
        base64 = await apoio.ler(caminho, (parte - 1) * PARTE_BYTES, Math.min(PARTE_BYTES, size - (parte - 1) * PARTE_BYTES))
      } catch {
        return falhou('nao-achei')
      }
      if (typeof base64 !== 'string' || !base64) return falhou('falha')
      if (parado) return false
      let r: { status: number; json: any }
      try {
        r = await apoio.enviar(`?project=${encodeURIComponent(projeto)}&parte=${parte}&partes=${partes}${envio ? `&envio=${envio}` : ''}`, base64)
      } catch {
        return false
      }
      if (r.status === 0 || r.status === 401) return false
      if (r.status === 404) {
        antigo = true
        return falhou('falha')
      }
      if (r.status !== 200) return falhou(FALHA_DO_STATUS[r.status] ?? 'falha')
      if (parte < partes) envio = String(r.json?.envio ?? '')
      else if (typeof r.json?.id === 'string') s.id = r.json.id
      else return falhou('falha')
    }
    return true
  }
  async function rodar(projeto: string): Promise<void> {
    for (let i = 0; i < estado.length; i++) {
      if (parado) return
      if (estado[i]!.id || estado[i]!.falha) continue
      if (antigo) estado[i]!.falha = 'falha'
      else if (!(await uma(i, projeto))) return
    }
  }
  const pendentes = () => estado.filter(s => !s.id && !s.falha).length

  return {
    async garantir(projeto) {
      if (pendentes() && !parado) {
        const t0 = apoio.agora()
        const p = apoio.prazo(restante)
        emCurso ??= rodar(projeto).catch(() => {}).finally(() => { emCurso = null })
        const venceu = await Promise.race([emCurso.then(() => false), p.fim.then(() => true, () => false)])
        p.cancelar()
        restante -= Math.max(0, apoio.agora() - t0)
        if (venceu || restante <= 0) parado = true
      }
      const lista: ImagemPublicada[] = pedido.imagens.map((x, i) => {
        const s = estado[i]!
        return s.id ? { id: s.id, legenda: x.legenda } : { falha: s.falha ?? (parado ? 'demorou' : 'falha'), legenda: x.legenda, nome: nomeDoArquivo(x.caminho) }
      })
      if (pedido.demais) lista.push({ falha: 'excesso', legenda: '', nome: '', quantos: pedido.demais })
      return lista
    },
    situacao: () => ({
      boas: estado.filter(s => s.id).length,
      pendentes: parado ? 0 : pendentes(),
      antigo,
      falhas: pedido.imagens.flatMap((x, i) => (estado[i]!.id ? [] : [{ nome: nomeDoArquivo(x.caminho), falha: estado[i]!.falha ?? (parado ? 'demorou' : 'falha') }])),
      demais: pedido.demais,
    }),
  }
}

// O motivo, para o agente que pediu (o cartão tem os seus próprios textos).
export function motivoDaFalha(falha: string): string {
  if (falha === 'tipo') return tr('não é PNG, JPEG, GIF nem WebP')
  if (falha === 'grande') return tr('passa de 5 MB')
  if (falha === 'nao-achei') return tr('arquivo não encontrado')
  if (falha === 'link') return tr('é um link simbólico')
  if (falha === 'caminho') return tr('caminho não aceito')
  if (falha === 'cheio') return tr('a pasta de imagens está cheia')
  if (falha === 'demorou') return tr('o envio demorou demais')
  return tr('não foi possível enviar')
}

// Linha curta para a caixa do app, que só mostra texto. Vazia quando não há imagem a ver no escritório.
export function notaNoApp(e: EnvioDeImagens | null): string {
  const s = e?.situacao()
  const n = s && !s.antigo ? s.boas + s.pendentes : 0
  if (!n) return ''
  return n === 1 ? tr('(1 imagem no cartão do escritório)') : tr('({n} imagens no cartão do escritório)', { n })
}

// Servidor sem a rota: a tela antiga não conhece `images`, então o aviso vai no contexto, que ela mostra.
export function contextoComAviso(contexto: string, e: EnvioDeImagens): string {
  if (!e.situacao().antigo) return contexto
  const aviso = avisoServidorAntigo()
  return contexto ? `${contexto.slice(0, 1000 - aviso.length - 2)}\n\n${aviso}` : aviso
}
export const avisoServidorAntigo = (): string => tr('As imagens não apareceram: o servidor do escritório é de uma versão anterior. Reinicie-o para vê-las aqui.')

// Acrescentado ao resultado da ferramenta: o agente fica sabendo o que o usuário não viu. Vazio quando todas apareceram.
export function notaAoAgente(e: EnvioDeImagens | null): string {
  const s = e?.situacao()
  if (!s || (!s.falhas.length && !s.demais)) return ''
  const partes = s.antigo ? [avisoServidorAntigo().replace(/\.$/, '')] : s.falhas.map(f => `${f.nome}: ${motivoDaFalha(f.falha)}`)
  if (s.demais) partes.push(tr('{n} além do máximo de {max}', { n: s.demais, max: IMAGENS_MAX }))
  return '\n\n' + tr('Imagens que o usuário não viu no cartão: {lista}. Se precisar delas, corrija e pergunte de novo ou envie pelo app.', { lista: partes.join('; ') })
}
