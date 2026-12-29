import type { DocRecord } from '../../db/db';
import { toBibTeXLibrary } from '../../library/bibtex';
import { download } from '../../services/export';

export function exportBib(docs: DocRecord[]) {
  const name = docs.length === 1 ? docs[0].title.slice(0, 40) || 'reference' : 'references';
  download(`${name}.bib`, toBibTeXLibrary(docs.map((d) => ({ meta: d.meta }))), 'text/plain;charset=utf-8');
}
