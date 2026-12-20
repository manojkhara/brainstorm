import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

const ASSET = /^asset:([0-9a-f]{16}\.[a-z]+)$/;

/** Question text with formulas, tables and images. Raw HTML is never run. Rendered on the server. */
export function Markdown({ children, className = "" }: { children: string; className?: string }) {
  // A formula alone on its line is a displayed formula, even when written as $$x$$.
  const text = children
    .replace(/^[ \t]*(?:\$\$[^$\n]+\$\$[ \t]*)+$/gm, (line) =>
      line.replace(/\$\$([^$]+)\$\$/g, (_, body: string) => `\n$$$$\n${body.trim()}\n$$$$\n`),
    )
    .replace(/\[\[(?:drawing:\d+|missing image)\]\]/g, "*(Diagram not available yet)*");
  return (
    <div className={`prose ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: "ignore", errorColor: "var(--bad)" }]]}
        urlTransform={(url) => {
          const asset = ASSET.exec(url);
          return asset ? `/api/assets/${asset[1]}` : defaultUrlTransform(url);
        }}
        components={{
          table: ({ children }) => (
            <div className="overflow-x-auto" role="region" aria-label="Table" tabIndex={0}>
              <table>{children}</table>
            </div>
          ),
          // Only images stored in the platform, so a page never contacts other sites.
          img: ({ src, alt }) =>
            typeof src === "string" && src.startsWith("/api/assets/") ? (
              // eslint-disable-next-line @next/next/no-img-element -- private image, must not pass the optimiser cache
              <img src={src} alt={alt || "Diagram for this question"} className="diagram" />
            ) : null,
          a: ({ href, children }) => (
            <a href={href} rel="noreferrer noopener">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
