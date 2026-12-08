import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatMarkdown } from './ChatMarkdown';

const render = (text: string) => renderToStaticMarkup(<ChatMarkdown>{text}</ChatMarkdown>);

test('existing saved responses render emphasis, links and GFM tables instead of raw syntax', () => {
  const html = render(`This is an **M4 Mac mini** with *24 GB*.

| Model | Download | Assessment |
|---|---:|---|
| [Qwen3.5 9B](https://ollama.com/library/qwen3.5:9b) | 6.6 GB | **First choice.** |
| Gemma 4 12B | 8 GB | Comfortable. |`);
  assert.match(html, /<strong>M4 Mac mini<\/strong>/);
  assert.match(html, /<em>24 GB<\/em>/);
  assert.match(html, /<table>/);
  assert.match(html, /<th>Model<\/th>/);
  assert.match(html, /<strong>First choice\.<\/strong>/);
  assert.match(html, /href="https:\/\/ollama.com\/library\/qwen3.5:9b"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /\*\*|\|---/);
});

test('lists, headings, quotes, inline and fenced code retain their structure', () => {
  const html = render('## Notes\n\n1. First\n2. Second\n\n- Item\n  - Nested\n\n> Quoted\n\nUse `ollama ps`.\n\n```js\nconst value = "<script>";\n```');
  for (const tag of ['h2', 'ol', 'ul', 'blockquote', 'code', 'pre']) assert.match(html, new RegExp(`<${tag}[ >]`));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<pre tabindex="0" aria-label="Code block">/);
});

test('untrusted HTML and unsafe URLs cannot become executable content', () => {
  const html = render('[bad](javascript:alert%281%29)\n\n[encoded](jav&#x61;script:alert%281%29)\n\n[data](data:text/html,evil)\n\n<script>alert(1)</script>\n\n<iframe src="https://example.com"></iframe>\n\n<img src=x onerror=alert(1)>');
  assert.doesNotMatch(html, /<script|<iframe|<img|href=|onerror=/i);
});

test('model-generated image syntax does not automatically fetch remote resources', () => {
  const html = render('![An illustration](https://example.com/tracking-pixel.png)');
  assert.match(html, /\[Image: An illustration\]/);
  assert.doesNotMatch(html, /<img|src=/);
});

test('table and code scrolling are keyboard accessible, and footnote links stay on the page', () => {
  const html = render('| A | B |\n|---|---|\n| One | Two |\n\nA note[^one].\n\n[^one]: Footnote.');
  assert.match(html, /role="region" aria-label="Response table" tabindex="0"/);
  assert.match(html, /href="#user-content-fn-one"/);
  assert.doesNotMatch(html, /href="#[^"]*"[^>]*target=/);
});

test('plain text, escaped syntax, and incomplete in-progress Markdown still render', () => {
  assert.match(render('Plain text\n\nSecond paragraph.'), /<p>Plain text<\/p>\n<p>Second paragraph\.<\/p>/);
  assert.match(render('\\*literal\\*'), /\*literal\*/);
  assert.match(render('**Unfinished'), /Unfinished/);
});
