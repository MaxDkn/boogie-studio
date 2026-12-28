/// <reference types="vite/client" />

declare module 'virtual:morceaux' {
  const morceaux: import('./jeu').Fiche[]
  export default morceaux
}
