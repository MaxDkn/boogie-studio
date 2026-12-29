import type { Jeu } from './jeu'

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
  return suivant
}

export function parcours({etapes,duree}:Jeu, depart:Curseur, points:number[]) {
  const debut = depart.temps ?? (depart.position === 0 ? 0 : etapes[depart.position].debut)
  const boucle = points.length === 2
  const a = boucle ? etapes[points[0]].debut : 0
  const fin = boucle ? etapes[points[1]+1]?.debut ?? duree : duree
  const periode = Math.max(.001, fin-a)
  // Un clic après B permet aussi d'écouter la fin du morceau avant de revenir à A.
  const limite = boucle && depart.position <= points[1] ? fin : duree
  const premierTour = Math.max(0, limite-debut)
  function curseur(ecoule:number) {
    const reprise = boucle && ecoule >= premierTour
    const temps = reprise ? a + (ecoule-premierTour) % periode : Math.min(limite, debut+ecoule)
    let bas = reprise ? points[0] : depart.position
    let haut = reprise ? points[1] : etapes.length-1
    while (bas < haut) {
      const milieu = Math.ceil((bas+haut)/2)
      if (etapes[milieu].debut <= temps) bas = milieu
      else haut = milieu-1
    }
    return { position:bas, temps }
  }
  return { debut, limite, premierTour, boucle, a, fin, periode, curseur }
}
