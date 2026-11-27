import { NavLink } from 'react-router'
import type { NavLinkProps } from 'react-router'
import { setDirection } from './motion'

/** In-app link that morphs to the next screen (view transition). Gets `aria-current="page"` when active. */
export function Link({ onClick, ...rest }: NavLinkProps) {
  return (
    <NavLink
      viewTransition
      {...rest}
      onClick={(e) => {
        setDirection('nav')
        onClick?.(e)
      }}
    />
  )
}
