import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lireProjet } from '../scripts/morceaux.ts'

test('Le catalogue web suit les fichiers et les changements de famille sans embarquer les archives', t => {
  const racine = mkdtempSync(join(tmpdir(), 'boogie-'))
  t.after(() => rmSync(racine, { recursive:true, force:true }))
  const fiche = {id:'abc', nom:'Étude', famille:'Riffs', origine:'midi'}
  const son = Buffer.from('MThd-test')
  function creer(famille) {
    const dir = join(racine, famille, 'Étude--abc')
    mkdirSync(dir, {recursive:true})
    writeFileSync(join(dir,'infos.json'),JSON.stringify(fiche))
    writeFileSync(join(dir,'interpretation.mid'), son)
    return dir
  }
  creer('.catalogue-v13')
  creer('.import-123')
  assert.deepEqual(lireProjet(racine),[])
  const dir = creer('Licks')
  writeFileSync(join(dir,'privé.txt'),'hors catalogue')
  assert.deepEqual(lireProjet(racine),[{...fiche, famille:'Licks', midi:son.toString('base64'), xml:undefined}])
  const xml = '<score-partwise/>'
  writeFileSync(join(dir,'partition.musicxml'), xml)
  writeFileSync(join(dir,'infos.json'), JSON.stringify({...fiche,origine:'paire'}))
  assert.equal(lireProjet(racine)[0].xml,xml)
  const copie = creer('Riffs')
  assert.throws(()=>lireProjet(racine),/double/)
  rmSync(copie,{recursive:true})
  rmSync(join(dir,'interpretation.mid'))
  assert.throws(()=>lireProjet(racine),/incomplet/)
  symlinkSync(join(dir,'privé.txt'),join(dir,'interpretation.mid'))
  assert.throws(()=>lireProjet(racine),/Fichier attendu/)
})
