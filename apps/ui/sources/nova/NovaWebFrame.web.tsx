import * as React from 'react';

/** Nova: an HTML page inside the app on web and desktop, in a sandboxed iframe. */
export function NovaWebFrame(props: Readonly<{ url: string; title: string }>) {
  return (
    <iframe
      src={props.url}
      title={props.title}
      sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
      style={{ flex: 1, width: '100%', height: '100%', border: 'none', backgroundColor: 'white' }}
    />
  );
}
