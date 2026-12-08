import React, { memo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const plugins = [remarkGfm];
const components: Components = {
  a({ children, href, title }) {
    if (!href) return <span>{children}</span>;
    const external = !href.startsWith('#');
    return <a href={href} title={title} target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}>{children}</a>;
  },
  // Model output must never load tracking pixels or remote images automatically.
  img({ alt }) {
    return <span>{alt ? `[Image: ${alt}]` : '[Image]'}</span>;
  },
  table({ children }) {
    return <div className="eidos-chat-table" role="region" aria-label="Response table" tabIndex={0}>
      <table>{children}</table>
    </div>;
  },
  pre({ children }) {
    return <pre tabIndex={0} aria-label="Code block">{children}</pre>;
  },
};

// Stable responses should not be reparsed when the composer or polling updates.
export const ChatMarkdown = memo(function ChatMarkdown({ children }: { children: string }) {
  return <div className="eidos-chat-markdown" data-chat-response>
    <Markdown remarkPlugins={plugins} components={components} skipHtml>{children}</Markdown>
  </div>;
});
