const piano = Array.from({ length: 88 }, (_, i) => i + 21)
  .filter(n => [0,2,4,5,7,9,11].includes(n % 12))
const central = piano.filter(n => n >= 36 && n <= 84)
const noms = ['Do', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si']

type Props = { complet: boolean, gauche: number[], droite: number[], jouer: (n: number) => void }

export default function Clavier({ complet, gauche, droite, jouer }: Props) {
  const blanches = complet ? piano : central
  function touche(n: number, repos: string) {
    return {
      role: 'button',
      tabIndex: 0,
      'aria-label': noms[n % 12] + ' ' + (Math.floor(n / 12) - 1),
      fill: gauche.includes(n) ? 'var(--bleu)' : droite.includes(n) ? 'var(--orange)' : repos,
      onClick: () => jouer(n),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (!e.repeat) jouer(n)
        }
      },
    }
  }

  return <svg className="clavier" viewBox={`0 0 ${blanches.length * 30} 134`} role="group" aria-label="Piano">
    {blanches.map((note, i) => <g key={note}>
      <rect x={30 * i + .6} width="28.8" height="133" rx="3" {...touche(note, '#fff')} />
      {note % 12 === 0 && <text x={30 * i + 15} y="120" textAnchor="middle" pointerEvents="none"
        fontSize="10" fill={gauche.includes(note) || droite.includes(note) ? '#fff' : '#797974'}>Do{note / 12 - 1}</text>}
    </g>)}
    {blanches.map((note, i) => blanches[i + 1] === note + 2 && (
      <rect key={note + 1} x={30 * i + 21} y="-5" width="18" height="87" rx="3"
        {...touche(note + 1, '#222322')} stroke="#222322" strokeWidth="1.5" />
    ))}
  </svg>
}
