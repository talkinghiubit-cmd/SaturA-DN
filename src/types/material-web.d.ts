import type * as React from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'md-filled-button': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          disabled?: boolean;
          type?: string;
        },
        HTMLElement
      >;
      'md-filled-tonal-button': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          disabled?: boolean;
          type?: string;
        },
        HTMLElement
      >;
      'md-outlined-button': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          disabled?: boolean;
          type?: string;
        },
        HTMLElement
      >;
      'md-text-button': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          disabled?: boolean;
          type?: string;
        },
        HTMLElement
      >;
      'md-switch': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          selected?: boolean;
          disabled?: boolean;
          icons?: boolean;
        },
        HTMLElement
      >;
      'md-slider': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          min?: number;
          max?: number;
          step?: number;
          value?: number;
          labeled?: boolean;
          disabled?: boolean;
        },
        HTMLElement
      >;
      'md-linear-progress': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          value?: number;
          max?: number;
          indeterminate?: boolean;
        },
        HTMLElement
      >;
      'md-divider': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
    }
  }
}
