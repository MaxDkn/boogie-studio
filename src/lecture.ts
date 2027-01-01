import type { Jeu, Morceau, Note } from './jeu'

export type Curseur = { position: number, temps?: number }
export type Reperage = { marqueurs: number[], marquer: (p:number) => void }

export function basculerMarqueur(points:number[], p:number) {
  if (points.includes(p)) return points.filter(n => n !== p)
  if (points.length === 2) {
    const [debut, fin] = points
    // À égale distance, conserver le début de la boucle.
    return Math.abs(p-debut) < Math.abs(p-fin) ? [p, fin] : [debut, p]
  }
  return [...points, p].sort((a,b) => a-b)
}

// B est inclus. Les étapes sans note à travailler peuvent être sautées.
export function suiteApprentissage(p:number, suivant:number, nombre:number, points:number[], prochaine:(p:number)=>number) {
  if (points.length === 2 && ((p <= points[1] && suivant > points[1]) || suivant >= nombre)) {
    const retour = prochaine(points[0])
    if (retour <= points[1]) return retour
  }
  return suivant >= nombre ? prochaine(0) : suivant
}

// En millisecondes, de la première à la dernière attaque de l’accord.
export const toleranceAccord = 120

type Etat = {
  mode: 'pause' | 'ecoute'
  position: number
  jouees: number[]
  premiereAttaque?: number
  touches?: Note[]
  depart?: Curseur
}

export function exercice({jeu:{etapes}, origine}: Morceau, droiteSeule=false) {
  const complet = origine !== 'catalogue' && origine !== 'json'
  const attendues = (p:number) => droiteSeule ? etapes[p].notes.filter(n => !n.gauche) : etapes[p].notes
  function prochaine(p:number) {
    while (p < etapes.length && !attendues(p).length) p++
    return p
  }
  const premiere = prochaine(0)
  const debut: Etat = {mode:'pause', position:premiere < etapes.length ? premiere : 0, jouees:[]}

  // Garder le temps exact de reprise, même si la prochaine note est plus loin.
  function pause(depart:Curseur, marqueurs:number[]=[]): Etat {
    const p = depart.position
    const cible = suiteApprentissage(p, prochaine(p), etapes.length, marqueurs, prochaine)
    const horsBoucle = marqueurs.length === 2 && p >= marqueurs[0] && p <= marqueurs[1] &&
      (cible < marqueurs[0] || cible > marqueurs[1])
    return { ...debut, position:horsBoucle || cible >= etapes.length ? p : cible, depart }
  }

  function valider(etat:Etat, n:number, marqueurs:number[], enfoncee=true, instant=performance.now()): Etat {
    if (etat.mode === 'ecoute') return etat
    if (!enfoncee) {
      if (!etat.jouees.includes(n)) return etat
      const jouees = etat.jouees.filter(note => note !== n)
      return { ...etat, jouees, premiereAttaque:jouees.length ? etat.premiereAttaque : undefined }
    }
    const p = etat.position
    const cibles = new Set(attendues(p).map(note => note.hauteur))
    if (!cibles.has(n)) return etat
    const expire = etat.premiereAttaque === undefined || instant - etat.premiereAttaque > toleranceAccord
    const tenues = expire ? [] : etat.jouees
    if (tenues.includes(n)) return etat
    const jouees = [...tenues, n]
    if (jouees.length < cibles.size) return { ...etat, jouees, premiereAttaque:expire ? instant : etat.premiereAttaque }
    const suite = suiteApprentissage(p, prochaine(p+1), etapes.length, marqueurs, prochaine)
    return { ...debut, position:suite, depart:{position:suite} }
  }
  return { complet, debut, attendues, pause, valider, disponible:premiere < etapes.length }
}

export function parcours({etapes,duree}:Jeu, depart:Curseur, points:number[]) {
  const debut = depart.temps ?? (depart.position === 0 ? 0 : etapes[depart.position].debut)
  // Sans paire de marqueurs, chaque tour reprend au début du morceau.
  const delimite = points.length === 2
  const premiere = delimite ? points[0] : 0
  const derniere = delimite ? points[1] : etapes.length-1
  const a = delimite ? etapes[premiere].debut : 0
  const fin = etapes[derniere+1]?.debut ?? duree
  const periode = Math.max(.001, fin-a)
  // Un clic après B permet aussi d'écouter la fin du morceau avant de revenir à A.
  const limite = depart.position <= derniere ? fin : duree
  const premierTour = Math.max(0, limite-debut)
  function curseur(ecoule:number) {
    const reprise = ecoule >= premierTour
    const temps = reprise ? a + (ecoule-premierTour) % periode : Math.min(limite, debut+ecoule)
    let bas = reprise ? premiere : depart.position
    let haut = reprise ? derniere : etapes.length-1
    while (bas < haut) {
      const milieu = Math.ceil((bas+haut)/2)
      if (etapes[milieu].debut <= temps) bas = milieu
      else haut = milieu-1
    }
    return { position:bas, temps }
  }
  return { debut, limite, premierTour, a, fin, periode, curseur }
}
