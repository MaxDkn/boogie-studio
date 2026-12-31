import type { Famille } from './apercu'
import type { Etape } from './jeu'

export const normaliser = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()

const mots: Record<Famille, RegExp> = {
  Basses: /\b(?:basses?|bass|basslines?)\b/,
  Chords: /\b(?:accords?|chords?)\b/,
  Riffs: /\briffs?\b/,
  Licks: /\blicks?\b/,
  Turnarounds: /\bturn[ -]?arounds?\b/,
  'Intros & Endings': /\b(?:intros?|introductions?|endings?|outros?|codas?)\b/,
  Mixtes: /\b(?:mixtes?|mix|mixed|medleys?|melanges?)\b/,
}

export function reunir(a?:Famille, b?:Famille): Famille | undefined {
  return a && b && a !== b ? 'Mixtes' : a ?? b
}

export function indication(texte: string) {
  const motsDuTitre = normaliser(texte).replace(/[_0-9]+/g,' ')
  let famille: Famille | undefined
  for (const f of Object.keys(mots) as Famille[]) {
    if (mots[f].test(motsDuTitre)) famille = reunir(famille, f)
  }
  return famille
}

export function identifier(titre:string) {
  const balise = titre.match(/^\[([^\]]+)\]\s*(.+)$/)
  const famille = balise && indication(balise[1])
  return famille ? { nom:balise![2].trim(), famille } : { nom:titre, famille:undefined }
}

export function estimer(etapes:Etape[]): Famille {
  const mesures = new Map<number, string[]>()
  let attaques = 0, accords = 0
  for (const e of etapes) {
    const dessus = e.notes.filter(n => !n.gauche).map(n=>n.hauteur).sort((a,b)=>a-b)
    if (!dessus.length) continue
    attaques++
    if (dessus.length >= 2) accords++
    const ligne = mesures.get(e.mesure) ?? []
    ligne.push(dessus.join('+'))
    mesures.set(e.mesure,ligne)
  }
  if (!attaques) return 'Basses'
  if (accords >= attaques * .65) return 'Chords'
  const lignes = [...mesures.values()]
  const blocsAccords = lignes.some(l=>l.length>=2 && l.every(n=>n.includes('+')))
  const blocsMelodie = lignes.some(l=>l.length>=3 && l.every(n=>!n.includes('+')))
  if (blocsAccords && blocsMelodie) return 'Mixtes'
  const motifs = new Set<string>()
  let reprises = 0
  for (const ligne of lignes) {
    const motif = ligne.join(',')
    if (ligne.length >= 2 && motifs.has(motif)) reprises++
    motifs.add(motif)
  }
  if (reprises && reprises >= lignes.length / 4) return 'Riffs'
  return lignes.length <= 4 ? 'Licks' : 'Mixtes'
}
