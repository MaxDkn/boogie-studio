import DOMPurify from 'dompurify'
import { idMidi } from './notation'
import { unzipSync, strFromU8 } from 'fflate'
import { VerovioToolkit } from 'verovio/esm'
import { formatStandard, type Format, type Morceau } from './jeu'

const max = 12 * 1024 * 1024

function documentXml(texte: string) {
  if (/<!ENTITY/i.test(texte)) throw Error('Déclaration d’entité non prise en charge.')
  const doc = new DOMParser().parseFromString(texte,'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw Error('Document XML illisible.')
  return doc
}

export async function lirePartition(file: File) {
  if (file.size > max) throw Error('Partition trop volumineuse (12 Mo maximum).')
  let texte: string
  if (/\.mxl$/i.test(file.name)) {
    let taille = 0
    const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {filter: entree => {
      if (!/\.(musicxml|xml)$/i.test(entree.name)) return false
      taille += entree.originalSize
      if (taille > max) throw Error('Partition décompressée trop volumineuse.')
      return true
    }})
    const meta = archive['META-INF/container.xml']
    const nom = meta && documentXml(strFromU8(meta)).querySelector('rootfile')?.getAttribute('full-path')
    if (!nom || !archive[nom]) throw Error('Partition absente de l’archive MXL.')
    texte = strFromU8(archive[nom])
  } else texte = await file.text()
  const racine = documentXml(texte).documentElement
  if (racine.localName !== 'score-partwise' || !racine.querySelector('part measure note pitch'))
    throw Error('Choisis une partition MusicXML par parties contenant des notes.')
  return texte
}

export function nettoyerSVG(svg: string) {
  const fragment = DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true}, RETURN_DOM_FRAGMENT:true,
    FORBID_TAGS:['style','image','foreignObject','a'], ADD_TAGS:['use'], ADD_ATTR:['xlink:href','href']})
  if (!fragment) throw Error('Impossible de préparer la partition.')
  fragment.querySelectorAll('.placeholder').forEach(e => e.remove())
  fragment.querySelectorAll('use').forEach(e => {
    if (!(e.getAttribute('xlink:href') ?? e.getAttribute('href'))?.startsWith('#')) e.remove()
  })
  return fragment
}

function miseEnPage(xml:string, colonnes:number) {
  const doc = documentXml(xml)
  const parties = Array.from(doc.getElementsByTagNameNS('*','part'))
  let nombre = 0
  for (const partie of parties) {
    const mesures = Array.from(partie.getElementsByTagNameNS('*','measure'))
    nombre = Math.max(nombre, mesures.length)
    mesures.forEach((mesure,i) => {
      const impressions = Array.from(mesure.getElementsByTagNameNS('*','print'))
      for (const indication of impressions) {
        indication.removeAttribute('new-system')
        indication.removeAttribute('new-page')
        indication.removeAttribute('page-number')
        indication.removeAttribute('blank-page')
      }
      if (!i || i % colonnes !== 0) return
      const debut = impressions[0] ?? doc.createElementNS(mesure.namespaceURI,'print')
      debut.setAttribute('new-system','yes')
      if (!impressions.length) mesure.insertBefore(debut,mesure.firstChild)
    })
  }
  return { nombre, contenu:new XMLSerializer().serializeToString(doc.documentElement),
    sauts:nombre > colonnes ? 'line' : 'none' } as const
}

async function chargerVerovio() {
  // Module minimal (func (try_table)) pour les anciennes WebView sans try_table.
  const moderne = WebAssembly.validate(Uint8Array.of(
    0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 3,2,1,0, 10,8,1,6,0,0x1f,0x40,0,11,11,
  ))
  const { default: creer } = moderne ? await import('virtual:verovio') : await import('verovio/wasm')
  return creer()
}

let moduleMusical: ReturnType<typeof chargerVerovio> | undefined
export function prechargerVerovio() {
  if (!moduleMusical) {
    moduleMusical = chargerVerovio()
    // En cas d'échec en arrière-plan, la prochaine ouverture pourra réessayer.
    moduleMusical.catch(() => { moduleMusical = undefined })
  }
  return moduleMusical
}

export async function graver(xml: string, impression = false, format:Format = formatStandard) {
  const {colonnes, lignes} = impression ? formatStandard : format
  const { contenu, sauts, nombre } = miseEnPage(xml,colonnes)
  const outil = new VerovioToolkit(await prechargerVerovio())
  try {
    outil.setOptions({inputFrom:'musicxml', pageWidth:impression ? 2050 : 450 + 550*colonnes,
      pageHeight:impression ? 2700 : Math.max(1000,700*lignes), header:'none',
      minLastJustification:!impression && nombre % colonnes === 0 ? 0 : 0.8,
      footer:'none', systemMaxPerPage:impression ? 5 : lignes, adjustPageHeight:true, svgViewBox:true, breaks:sauts})
    if (!outil.loadData(contenu) || !outil.getPageCount()) throw Error('Partition illisible.')
    const midi = outil.renderToMIDI()
    if (!midi) throw Error('Impossible de lire les notes de cette partition.')
    return {outil, midi}
  } catch (e) {
    outil.destroy()
    throw e
  }
}

export function reperes(outil: VerovioToolkit, m: Morceau, generee = false) {
  const etapes = m.jeu.etapes
  const positions = new Map<string, number[]>()
  const points = etapes.map(() => [] as {id:string, gauche:boolean}[])
  const pages = etapes.map(() => 0)
  // Dans une partition générée, chaque tête conserve l'identifiant de son attaque MIDI,
  // même lorsque deux attaques légèrement décalées se lisent comme un accord.
  if (generee) {
    etapes.forEach((e,p) => {
      e.notes.forEach((n,j) => {
        const id = idMidi(p,j)
        positions.set(id,[p])
        points[p].push({id,gauche:n.gauche})
      })
      const premiere = points[p][0]
      pages[p] = premiere ? outil.getPageWithElement(premiere.id) : pages[p-1] || 1
      if (pages[p] < 1) throw Error('Note MIDI introuvable dans la partition.')
    })
    return {pages,points,positions}
  }
  const files = new Map<number, number[]>()
  for (let p = etapes.length-1; p >= 0; p--) {
    for (const note of etapes[p].notes) {
      const file = files.get(note.hauteur) ?? []
      file.push(p)
      files.set(note.hauteur,file)
    }
  }
  let precedent = 0
  for (const groupe of outil.renderToTimemap({includeMeasures:true})) {
    if (!groupe.on?.length) continue
    while (precedent < etapes.length && !etapes[precedent].notes.length) precedent++
    let avance = precedent
    for (const joue of groupe.on) {
      const id = outil.getNotatedIdForElement(joue) || joue
      const hauteur = outil.getMIDIValuesForElement(id).pitch
      const file = files.get(hauteur)
      if (!file) continue
      while (file.length && file[file.length-1] < precedent-1) file.pop()
      if (!file.length || file[file.length-1] > precedent+16) continue
      const p = file.pop()!
      avance = Math.max(avance,p)
      const gauche = etapes[p].notes.find(n => n.hauteur === hauteur)!.gauche
      points[p].push({id,gauche})
      if (!pages[p]) pages[p] = outil.getPageWithElement(id)
      const visites = positions.get(id) ?? []
      visites.push(p)
      positions.set(id,visites)
    }
    precedent = avance
    if (etapes[precedent+1]?.notes.length === 0) precedent++
  }
  for (let p=0; p<pages.length; p++) if (pages[p] < 1) pages[p] = pages[p-1] || 1
  return {pages,points,positions}
}
