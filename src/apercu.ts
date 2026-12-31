export const familles = ['Basses', 'Chords', 'Riffs', 'Licks', 'Turnarounds', 'Intros & Endings', 'Mixtes'] as const
export type Famille = typeof familles[number]
export type Mesure = { accord: string, basse: number[], dessus: number[][] }
export type Etude = { nom: string, famille: Famille, mesures: Mesure[], shuffle?: boolean }

export function attaque(m: Mesure, croche: number): number[] {
  if (m.dessus.length === 8) return m.dessus[croche]
  return croche % 2 ? [] : m.dessus[croche / 2]
}

export const tempo = 180
export const secondeParTemps = 60 / tempo

export function catalogue(grille: string[]): Etude[] {
  const motif = [0, 0, 9, 0, 7, 0, 9, 7]
  return [{ nom:'Shuffle en do', famille:'Basses', shuffle:true,
    mesures:grille.map(accord => {
      const fondamentale = accord === 'F7' ? 53 : accord === 'G7' ? 55 : 48
      return { accord, basse:motif.map(n => fondamentale + n), dessus:[[],[],[],[]] }
    }) }]
}
