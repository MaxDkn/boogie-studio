import { readFileSync } from 'node:fs'
import { parseAst, type Plugin } from 'vite'

// Verovio 6.5 embeds its Wasm as a byte string in the Emscripten loader.
// Keep the loader intact and translate legacy exception handling at build time.
async function modernVerovio() {
  const source = readFileSync(new URL(import.meta.resolve('verovio/wasm')), 'utf8')
  const prefix = 'function findWasmBinary(){return binaryDecode('
  const offset = source.indexOf(prefix)
  const start = offset + prefix.length
  const end = source.indexOf(')}function getBinarySync(', start)
  if (offset < 0 || end < 0) throw Error('Unexpected Verovio Wasm loader')
  const statement = parseAst(source.slice(start, end)).body[0]
  if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'Literal'
      || typeof statement.expression.value !== 'string') throw Error('Invalid Verovio Wasm string')

  const { default: binaryen } = await import('binaryen')
  const wasm = binaryen.readBinary(Buffer.from(statement.expression.value, 'latin1'))
  try {
    // Validate the browser target with Binaryen. Node 24.13 cannot execute
    // try_table, even when the browser requesting this module supports it.
    const f = binaryen.Features
    wasm.setFeatures(f.BulkMemory | f.BulkMemoryOpt | f.ReferenceTypes | f.Multivalue |
      f.ExceptionHandling | f.MutableGlobals | f.NontrappingFPToInt | f.SignExt)
    wasm.runPasses(['translate-to-exnref'])
    if (!wasm.validate()) throw Error('Invalid translated Verovio Wasm')
    const bytes = wasm.emitBinary()
    return source.slice(0, start) + `atob("${Buffer.from(bytes).toString('base64')}")` + source.slice(end)
  } finally {
    wasm.dispose()
  }
}

export function verovio(): Plugin {
  return {
    name: 'boogie-verovio',
    resolveId(id) {
      if (id === 'virtual:verovio') return '\0' + id
    },
    load(id) {
      if (id === '\0virtual:verovio') return modernVerovio()
    },
  }
}
