import { useNavigate } from 'react-router'
import { setDirection } from './motion'

/** `go(to)` navigates with a view transition. `dir` picks the motion: screen change (`nav`) or a sideways slide (`next` / `prev`). */
export function useGo() {
  const navigate = useNavigate()
  return (to: string, dir: 'nav' | 'next' | 'prev' = 'nav') => {
    setDirection(dir)
    // flushSync: the router then starts the transition straight away and renders the screen in one go inside it, instead of
    // rendering once to announce the transition and again, in slices, for the screen. Measured 10 to 25% sooner on screen.
    void navigate(to, { viewTransition: true, flushSync: true })
  }
}
