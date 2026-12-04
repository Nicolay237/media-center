import type { DetailedHTMLProps, HTMLAttributes } from 'react'

type MdProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
  [prop: string]: unknown
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'md-filled-button': MdProps
      'md-filled-tonal-button': MdProps
      'md-text-button': MdProps
      'md-icon': MdProps
      'md-icon-button': MdProps
      'md-circular-progress': MdProps
      'md-outlined-text-field': MdProps
      'md-outlined-select': MdProps
      'md-select-option': MdProps
    }
  }
}
