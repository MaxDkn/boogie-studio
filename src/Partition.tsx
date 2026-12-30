import { useMemo } from 'react'
import type { Reperage } from './lecture'
import { mesuresParLigne, type Format, type PisteMidi } from './jeu'
import { sol, fa, quatre, accolade, note } from './symboles'

const degres = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]
function y(midi: number, haut: boolean) {
  const rang = 7 * Math.floor(midi / 12) + degres[midi % 12]
  return haut ? 80 - (rang - 37) * 5 : 163 - (rang - 25) * 5
}

function Portee({ debut, largeur }: { debut: boolean, largeur: number }) {
  return <g fill="currentColor">
    {[40, 123].map(top => <g key={top}>
      {[0, 10, 20, 30, 40].map(d => <path key={d} d={`M18 ${top + d}H${largeur}`} stroke="#686963" strokeWidth=".95" />)}
      {debut && [20, 40].map(d => <path key={d} transform={`translate(66 ${top + d}) scale(.04 -.04)`} d={quatre} />)}
    </g>)}
    <path d="M18 40V163" stroke="currentColor" strokeWidth="1.4" />
    <path d={accolade} transform="translate(15 101.5) scale(.045 -.0375)" />
    <path d={sol} transform="translate(28 70) scale(.04 -.04)" />
    <path d={fa} transform="translate(28 133) scale(.04 -.04)" />
  </g>
}

function Tete({ x, hauteur, haut, creuse, becarre }: { x: number, hauteur: number, haut: boolean, creuse?: boolean, becarre?: boolean }) {
  const cy = y(hauteur, haut)
  return <g>
    {(haut ? [90, 30, 20, 10, 0, -10, -20, -30, -40, -50] : [113, 103, 173, 183, 193, 203, 213, 223]).map(ligne => {
      const dessous = ligne > (haut ? 80 : 163)
      if (dessous ? cy < ligne : cy > ligne) return null
      return <path key={ligne} d={`M${x - 10} ${ligne}h20`} stroke="currentColor" strokeWidth="1.3" />
    })}
    {[1, 3, 6, 8, 10].includes(hauteur % 12) &&
      <text x={x - 24} y={cy + 5} fontSize="25" fontFamily="serif" fill="currentColor">♭</text>}
    {becarre && <text x={x-21} y={cy+6} fontSize="21" fontFamily="serif" fill="currentColor">♮</text>}
    <path transform={`translate(${x - 6.5} ${cy}) scale(.04 -.04)`} d={note} fill="currentColor" />
    {creuse && <ellipse cx={x} cy={cy} rx="4.3" ry="2.9" fill="white" transform={`rotate(24 ${x} ${cy})`} />}
  </g>
}

type PropsMidi = Partial<Reperage> & { morceau: PisteMidi, position: number, deplacer: (p: number) => void }
export function PartitionMidi({ morceau, position, deplacer, format, marqueurs, marquer }: PropsMidi & {format:Format}) {
  const {colonnes, lignes:hauteur} = format
  const lignes = useMemo(() => decouper(morceau,colonnes), [morceau,colonnes])
  const page = hauteur * Math.floor((lignes.findIndex(n => n > position) - 1) / hauteur)
  return <div className="partition" style={{gridTemplateRows:'repeat('+hauteur+',minmax(0,1fr))'}}>
    {Array.from({length:hauteur},(_,k)=>page+k).filter(i => i+1 < lignes.length).map(i =>
      <SystemeMidi key={i} {...{morceau,position,deplacer,lignes,i,colonnes,marqueurs,marquer}}/>)}
  </div>
}

export function decouper({mesures,jeu}:PisteMidi, colonnes=mesuresParLigne) {
  const lignes = []
  for (let i=0; i<mesures.length; i+=colonnes) lignes.push(mesures[i].premiere)
  return [...lignes,jeu.etapes.length]
}

export function SystemeMidi({morceau,position,deplacer,lignes,i,marqueurs=[],marquer,colonnes=mesuresParLigne}: PropsMidi & {
  lignes:number[], i:number, colonnes?:number
}) {
  const { mesures, jeu: { etapes } } = morceau
  const debut = lignes[i], fin = lignes[i+1]
  const groupes = etapes.slice(debut, fin)
  const largeur = Math.max(144 + 293*colonnes, 144 + 30*groupes.length)
  const hauteurs = groupes.flatMap(g => g.notes.map(n => y(n.hauteur, !n.gauche)))
  const haut = Math.min(0, ...hauteurs.map(v => v - 21))
  const bas = Math.max(205, ...hauteurs.map(v => v + 15))
  const premiere = mesures[groupes[0].mesure]
  const derniere = mesures[groupes[groupes.length-1].mesure]
  const t0 = premiere.premiere === debut ? premiere.debut : groupes[0].debut
  const t1 = etapes[fin]?.mesure === groupes[groupes.length-1].mesure ? etapes[fin].debut : derniere.fin
  const espace = largeur-144
  const abscisse = (k: number) => 126 + 25*k + (espace - 25*groupes.length)*(groupes[k].debut-t0)/(t1-t0)
  return <svg key={debut} viewBox={`0 ${haut} ${largeur+12} ${bas-haut}`}
    aria-label={`Mesures ${groupes[0].mesure+1} à ${groupes[groupes.length-1].mesure+1}`}>
    <Portee debut={false} largeur={largeur} />
    {[40,123].map(top => <g key={top} fontSize={21} fontWeight={650} fontFamily="serif" textAnchor="middle">
      {premiere.signature.split('/').map((v,j) => <text key={j} x="78" y={top+17+20*j}>{v}</text>)}
    </g>)}
    <path d={`M${largeur} 40V163`} stroke="currentColor" strokeWidth="1.4" />
    {groupes.map((g,k) => {
      const p = debut+k, x = abscisse(k), actif = p === position
      const repere = marqueurs.includes(p)
      const barre = mesures[g.mesure].premiere === p
      const bord = k === 0 ? 93 : (abscisse(k-1)+x)/2
      const suivant = k+1 === groupes.length ? largeur : (abscisse(k+1)+x)/2
      return <g key={p} className="temps-midi" cursor="pointer"
        onClick={() => deplacer(p)} onContextMenu={e => { e.preventDefault(); if (g.notes.length) marquer?.(p) }}>
        <rect x={bord} y={haut} width={suivant-bord} height={bas-haut} fill="transparent" />
        {position >= 0 && <rect className="survol-midi" x={x-11} y={haut+8} width="22" height={bas-haut-18} rx="11" fill="none" />}
        {barre && k > 0 && <path d={`M${bord} 40V163`} stroke="currentColor" />}
        {(barre || !k) && <text x={k ? bord : 18} y={haut+23} fontSize="12" fill="#797974">{g.mesure+1}</text>}
        {actif && <rect x={x-13} y={haut+8} width="26" height={bas-haut-18} fill="var(--bleu)" opacity=".09" rx="13" />}
        {[true,false].map(gauche => {
          const accord = g.notes.filter(n => n.gauche === gauche).sort((a,b) => a.hauteur - b.hauteur)
          if (!accord.length) return null
          const ys = accord.map(n => y(n.hauteur, !gauche))
          const bas = ys[0], haut = ys[ys.length-1]
          const direction = (haut+bas)/2 > (gauche ? 143 : 60) ? 1 : -1
          const hampe = x + direction * 6
          const bout = direction > 0 ? haut-29 : bas+29
          const duree = Math.max(...accord.map(n => n.noires))
          const crochets = duree < .35 ? 2 : duree < .73 ? 1 : 0
          return <g key={Number(gauche)} data-portee={gauche ? 'g' : 'd'} color={actif ? gauche ? 'var(--bleu)' : 'var(--orange)' : 'currentColor'}>
            {duree < 3.5 && <path d={`M${hampe} ${direction > 0 ? bas : haut}V${bout}`} stroke="currentColor" strokeWidth="1.45" />}
            {Array.from({length: crochets}, (_,j) => <path key={j} transform={`translate(${hampe} ${bout+direction*j*6}) scale(1 ${direction})`}
              d="M0 0 C1 7 15 8 8 23 C11 11 1 11 0 7Z" fill="currentColor" />)}
            {accord.map((n,j) => <Tete key={n.hauteur} haut={!gauche} hauteur={n.hauteur}
              creuse={n.noires >= 1.65} x={x+(j && ys[j-1]-ys[j] < 9 ? direction*10 : 0)} />)}
          </g>
        })}
        {repere && <g className="repere-midi" transform={`translate(${x} ${haut+14})`}>
          <path d={`M0 9V${bas-haut-24}`} stroke="currentColor" opacity=".48" />
          <path d="M-8 -4H8L0 8Z" fill="currentColor" />
        </g>}
      </g>
    })}
  </svg>
}
