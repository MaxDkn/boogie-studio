import { type Etude, type Famille, secondeParTemps, attaque } from './apercu'

export const mesuresParLigne = 4
export type Format = { colonnes:number, lignes:number }
export const formatStandard:Format = { colonnes:mesuresParLigne, lignes:3 }

export function formatEcran(largeur:number, hauteur:number):Format {
  // Réserver la place des clés, puis garder environ 220 px par mesure.
  return {
    colonnes:Math.max(1,Math.min(mesuresParLigne, Math.floor((largeur-60)/220))),
    lignes:Math.max(1,Math.min(4, Math.floor(hauteur/150))),
  }
}

export type Note = {
  hauteur: number, debut: number, relache: number, fin: number,
  velocite: number, gain?: number, gauche: boolean, noires: number
}
export type Etape = { debut: number, mesure: number, tempsMesure?: number, notes: Note[] }
export type Jeu = { etapes: Etape[], duree: number }
export type MesureMidi = { debut: number, fin: number, signature: string, premiere: number }
export type Fiche = {
  id: string, nom: string, famille: Famille, midi: string, xml?: string, favorite?: boolean,
  origine: 'catalogue' | 'json' | 'midi' | 'xml' | 'paire'
}
export type PisteMidi = Fiche & { mesures: MesureMidi[], jeu: Jeu }
export type Morceau = PisteMidi

export function arranger(etude: Etude) {
  const etapes: Etape[] = []
  const temps = secondeParTemps
  const contretemps = etude.shuffle ? 2 / 3 : 1 / 2
  etude.mesures.forEach((m, mesure) => {
    m.basse.forEach((hauteur, i) => {
      const pair = i % 2 === 0
      const debut = (mesure * 4 + Math.floor(i / 2) + (pair ? 0 : contretemps)) * temps
      const fin = debut + (pair ? contretemps : 1 - contretemps) * temps * .9
      const notes = [{ hauteur, debut, fin, relache: fin, noires: .5, gauche: true,
        velocite: etude.shuffle ? [94,66,82,70,91,67,84,72][i] : 82 }]
      const phrase = m.dessus.length === 8
      const divise = phrase && attaque(m, i | 1).length > 0
      const longueur = divise ? (pair ? contretemps : 1 - contretemps) : 1
      const duree = temps * longueur
      const ligne = attaque(m,i)
      ligne.forEach((n, rang, accord) => {
        const sommet = rang === accord.length - 1
        if (!phrase) {
          const relache = debut + temps * .91
          notes.push({ hauteur: n, debut, relache, fin: relache, noires: 1, gauche: false,
            velocite: (sommet ? 93 : 76) - (i % 4 ? 5 : 0) })
          return
        }
        const lie = accord.length === 1 && divise
        const accent = [5,-6,8,-2,2,-5,7,0][i]
        const reponse = [0,-5,3,-2][mesure % 4]
        const approche = pair && divise && attaque(m,i+1)[0] === n+1
        const velocite = (sommet ? 88 : 72) + accent + reponse - (approche ? 16 : 0)
        const attaqueReelle = debut + rang * .003 + (pair ? .005 : 0)
        const relache = debut + duree * (lie ? .99 : accord.length > 1 ? .63 : .84)
        notes.push({ hauteur: n, debut: attaqueReelle, relache, fin: relache,
          noires: divise ? .5 : 1, gauche: false, velocite })
      })
      etapes.push({ debut, mesure, notes })
    })
  })
  const duree = etude.mesures.length * 4 * temps
  return { ...etude, jeu: { etapes, duree } }
}

export function minute(s: number) {
  const t = s > 0 ? Math.max(1, Math.round(s)) : 0
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')
}
