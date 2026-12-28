/// <reference types="vite/client" />

declare module 'virtual:tracks' {
  const tracks: import('./jeu').Fiche[]
  export default tracks
}
