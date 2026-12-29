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

type Etat = {
  mode: 'pause' | 'ecoute'
  position: number
  jouees: number[]
  touches?: Note[]
  depart?: Curseur
}

export function exercice({jeu:{etapes}, origine, famille}: Morceau) {
  const complet = origine !== 'catalogue' && origine !== 'json'
  const basse = famille === 'Basses'
  const attendues = (p:number) => etapes[p].notes.filter(n => complet || n.gauche === basse)
  function prochaine(p:number) {
    while (p < etapes.length && !attendues(p).length) p++
    return p
  }
  const premiere = Math.min(prochaine(0), etapes.length-1)
  const debut: Etat = {mode:'pause', position:premiere, jouees:[]}

  // L'écoute conserve son temps exact, même si on attend la prochaine note après un silence.
  function pause(depart:Curseur): Etat {
    let p = depart.position
    if (!complet && !basse && p % 2 && !attendues(p).length && attendues(p-1).length) p--
    const cible = prochaine(p)
    return { ...debut, position:cible < etapes.length ? cible : premiere, depart }
  }

  // Au clavier d’ordinateur, la main droite peut avancer sans jouer l’accompagnement.
  function prochaineDroite(p:number) {
    while (p < etapes.length && !etapes[p].notes.some(note => !note.gauche)) p++
    return p
  }

  function valider(etat:Etat, n:number, marqueurs:number[], clavier=false): Etat {
    if (etat.mode === 'ecoute' || etat.jouees.includes(n)) return etat
    const droite = clavier && complet && !basse && n >= 60 &&
      !attendues(etat.position).some(note => note.gauche && note.hauteur===n)
    const chercher = droite ? prochaineDroite : prochaine
    const avancer = (p:number, depuis:number) => {
      const suite = suiteApprentissage(p, chercher(depuis), etapes.length, marqueurs, chercher)
      // Une boucle de basse seule ne doit pas valider une note située hors de la boucle.
      if (marqueurs.length === 2 && p >= marqueurs[0] && p <= marqueurs[1] &&
        (suite < marqueurs[0] || suite > marqueurs[1])) return p
      return suite
    }
    const p = droite ? avancer(etat.position, etat.position) : etat.position
    if (p >= etapes.length) return etat
    const cibles = new Set(attendues(p).filter(note => !droite || !note.gauche).map(note => note.hauteur))
    if (!cibles.has(n)) return etat
    const jouees = [...etat.jouees.filter(note => cibles.has(note)), n]
    if (jouees.length < cibles.size) return p === etat.position
      ? { ...etat, jouees } : { ...etat, position:p, jouees, depart:{position:p} }
    const suite = avancer(p, p + 1)
    // Une étape validée remplace le point de reprise enregistré à la pause.
    return { ...debut, position:suite, depart:{position:suite} }
  }
  return { complet, debut, attendues, pause, valider }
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
