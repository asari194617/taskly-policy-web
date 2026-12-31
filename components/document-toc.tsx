import type { Heading } from "../lib/markdown";
import { Disclosure, DisclosureSummary } from "./dads/Disclosure";
import { Link } from "./dads/Link";

type DocumentTocProps = {
  headings: (Heading & { lang?: string })[];
  mobile?: boolean;
};

export function DocumentToc({ headings, mobile }: DocumentTocProps) {
  const list = (
    <ol>
      {headings.map(({ id, text, level, lang }) => (
        <li key={id} className={level > 2 ? "toc-nested" : undefined}>
          <Link href={`#${id}`} lang={lang}>
            {text}
          </Link>
        </li>
      ))}
    </ol>
  );

  if (!mobile) return list;
  return (
    <Disclosure className="mobile-toc">
      <DisclosureSummary>目次を開く</DisclosureSummary>
      {list}
    </Disclosure>
  );
}
