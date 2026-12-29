import { PDFDocument } from 'pdf-lib'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Morceau } from './jeu'
import { graver, nettoyerSVG } from './musicxml'
import { partitionAffichee } from './notation'
import { decouper, SystemeMidi } from './Partition'

const largeur = 2400, hauteur = 3394, marge = 125
const utile = largeur - 2*marge

async function dessiner(ctx: CanvasRenderingContext2D, svg:SVGSVGElement, y:number, h:number) {
  const cadre = svg.getAttribute('viewBox')?.split(/[ ,]+/).map(Number)
  if (!cadre?.[2] || !cadre[3]) throw Error('Dimensions de la partition invalides.')
  const zoom = Math.min(utile/cadre[2], h/cadre[3])
  const w = Math.round(cadre[2]*zoom), hauteur = Math.round(cadre[3]*zoom)
  svg.setAttribute('width', String(w))
  svg.setAttribute('height', String(hauteur))
  svg.setAttribute('color','#16181b')
  const contenu = new XMLSerializer().serializeToString(svg)
  const url = URL.createObjectURL(new Blob([contenu],{type:'image/svg+xml;charset=utf-8'}))
  try {
    const image = new Image()
    await new Promise<void>((ok,erreur) => {
      image.onload = () => ok()
      image.onerror = () => erreur(Error('Impossible de dessiner la partition.'))
      image.src = url
    })
    ctx.drawImage(image,Math.round((largeur-w)/2),y,w,hauteur)
  } finally { URL.revokeObjectURL(url) }
}

export async function creerPdf(m:Morceau) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(m.nom)
  pdf.setCreator('Boogie Studio')
  const canevas = document.createElement('canvas')
  canevas.width = largeur
  canevas.height = hauteur
  const ctx = canevas.getContext('2d',{alpha:false})
  if (!ctx) throw Error('Export PDF indisponible.')
  const partition = partitionAffichee(m)
  const xml = partition ? await graver(partition,true).catch(erreur => {
    if (m.xml) throw erreur
    return null
  }) : null
  const lignes = xml ? [] : decouper(m)
  const racine = document.createElement('div')
  const react = xml ? null : createRoot(racine)
  const parPage = 6
  const pages = xml ? xml.outil.getPageCount() : Math.ceil((lignes.length-1)/parPage)
  try {
    for (let page=1; page<=pages; page++) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,largeur,hauteur)
      ctx.fillStyle = '#191b20'
      ctx.textAlign = 'center'
      ctx.font = 'bold 78px Georgia, serif'
      ctx.fillText(m.nom,largeur/2,170,utile)
      ctx.font = '36px sans-serif'
      ctx.fillStyle = '#535963'
      ctx.fillText(page+' / '+pages,largeur/2,hauteur-84)
      if (xml) {
        const svg = nettoyerSVG(xml.outil.renderToSVG(page)).querySelector('svg')
        if (!svg) throw Error('Page MusicXML indisponible.')
        svg.querySelectorAll('ellipse,path,polygon,polyline,rect').forEach(e => e.setAttribute('stroke','currentColor'))
        await dessiner(ctx,svg,240,hauteur-410)
      } else {
        const espace = (hauteur-410)/parPage
        for (let k=0; k<parPage; k++) {
          const i = (page-1)*parPage+k
          if (i>=lignes.length-1) break
          flushSync(() => react!.render(<SystemeMidi morceau={m} position={-1} deplacer={()=>{}}
            lignes={lignes} i={i}/>))
          const svg = racine.querySelector('svg')
          if (!svg) throw Error('Portée MIDI indisponible.')
          await dessiner(ctx,svg,240+k*espace,espace-16)
        }
      }
      const png = await new Promise<Blob>((ok,erreur) =>
        canevas.toBlob(b => b ? ok(b) : erreur(Error('Échec de la conversion PDF.')), 'image/png'))
      const image = await pdf.embedPng(await png.arrayBuffer())
      const feuille = pdf.addPage([595.28,841.89])
      feuille.drawImage(image,{x:0,y:0,...feuille.getSize()})
      await image.embed()
    }
    return await pdf.save()
  } finally {
    xml?.outil.destroy()
    react?.unmount()
    canevas.width = canevas.height = 0
  }
}

export async function exporter(m:Morceau) {
  const pdf = await creerPdf(m)
  const nom = m.nom.replace(/[/\\:*?"<>|]/g,'_')
  if (isTauri()) {
    let brut = ''
    for (let i=0; i<pdf.length; i+=8192) brut += String.fromCharCode(...pdf.subarray(i,i+8192))
    const fichier = await invoke<string>('exporter_pdf',{nom,pdf:btoa(brut)})
    return 'Enregistré dans Téléchargements · '+fichier
  }
  const lien = document.createElement('a')
  lien.href = URL.createObjectURL(new Blob([new Uint8Array(pdf)],{type:'application/pdf'}))
  lien.download = nom+'.pdf'
  document.body.append(lien)
  lien.click()
  lien.remove()
  window.setTimeout(()=>URL.revokeObjectURL(lien.href),60000)
  return 'Téléchargement lancé · '+lien.download
}
