// The desk passes layout values to its stylesheets as CSS custom properties: style={{ '--at': 3 }}.
import 'react';

declare module 'react' {
  interface CSSProperties {
    [property: `--${string}`]: string | number | undefined;
  }
}
