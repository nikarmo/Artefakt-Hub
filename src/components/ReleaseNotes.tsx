import { Fragment } from 'react';
import { isSafeHttpsUrl } from '../lib/formatters';
import { parseMarkdown, type Inline } from '../lib/markdown';

function InlineContent({ content }: { content: Inline[] }) {
  return content.map((part, index) => {
    if (part.type === 'link' && isSafeHttpsUrl(part.url)) {
      return (
        <a
          key={index}
          href={part.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 hover:underline dark:text-blue-400"
        >
          {part.text}
        </a>
      );
    }
    if (part.type === 'bold') return <strong key={index}>{part.text}</strong>;
    if (part.type === 'code') {
      return (
        <code key={index} className="rounded bg-slate-100 px-1 font-mono text-xs dark:bg-zinc-900">
          {part.text}
        </code>
      );
    }
    return <Fragment key={index}>{part.text}</Fragment>;
  });
}

const INDENT = ['ml-4', 'ml-8', 'ml-12'];

export function ReleaseNotes({ source }: { source: string }) {
  return (
    <div className="space-y-2 text-sm break-words text-slate-700 dark:text-zinc-300">
      {parseMarkdown(source).map((block, index) => {
        if (block.type === 'code') {
          return (
            <pre
              key={index}
              className="overflow-x-auto rounded-lg bg-slate-100 p-3 font-mono text-xs dark:bg-zinc-900"
            >
              {block.text}
            </pre>
          );
        }
        if (block.type === 'heading') {
          return (
            <h3 key={index} className="pt-1 font-semibold text-slate-900 dark:text-zinc-100">
              <InlineContent content={block.content} />
            </h3>
          );
        }
        if (block.type === 'item') {
          return (
            <div key={index} className={`list-item list-disc ${INDENT[block.depth]}`}>
              <InlineContent content={block.content} />
            </div>
          );
        }
        return (
          <p key={index}>
            <InlineContent content={block.content} />
          </p>
        );
      })}
    </div>
  );
}
