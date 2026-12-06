import type { Prisma } from '@prisma/client';

export const ABBREVIATION_EXPANSIONS: Record<string, string[]> = {
  cgl: ['combined graduate level', 'ssc'],
  chsl: ['combined higher secondary level', 'ssc'],
  mts: ['multi tasking staff', 'ssc'],
  gd: ['general duty', 'constable'],
  je: ['junior engineer'],
  ibps: ['institute of banking personnel selection', 'banking'],
  sbi: ['state bank of india', 'banking'],
  po: ['probationary officer'],
  so: ['specialist officer'],
  rrb: ['railway recruitment', 'railways', 'ntpc'],
  rpsc: ['rajasthan public service commission', 'rajasthan'],
  ras: ['rajasthan administrative service'],
  hssc: ['haryana staff selection commission', 'haryana'],
  nsp: ['national scholarship portal', 'scholarship'],
  bpsc: ['bihar public service commission'],
  bssc: ['bihar staff selection commission'],
  btsc: ['bihar technical service commission'],
  csbc: ['central selection board of constable'],
  uppsc: ['uttar pradesh public service commission'],
  upsssc: ['uttar pradesh subordinate services selection commission'],
  mppsc: ['madhya pradesh public service commission'],
  mpsc: ['maharashtra public service commission'],
  rssb: ['rsmssb', 'rajasthan staff selection board'],
  rsmssb: ['rssb', 'rajasthan staff selection board'],
  reet: ['rajasthan eligibility examination for teachers'],
  htet: ['haryana teacher eligibility test'],
  ctet: ['central teacher eligibility test'],
  tet: ['teacher eligibility test'],
  nda: ['national defence academy'],
  cds: ['combined defence services'],
  gate: ['graduate aptitude test in engineering'],
  neet: ['national eligibility cum entrance test'],
  cuet: ['common university entrance test'],
  otr: ['one time registration'],
  tnpsc: ['tamil nadu public service commission'],
  dhs: ['directorate of health services'],
  ii: ['2', 'group-ii'],
  iii: ['3', 'group-iii'],
};

export function expandSearchTokens(rawQuery: string): string[][] {
  const tokens = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);

  return tokens.map((token) => {
    const expansions = ABBREVIATION_EXPANSIONS[token] ?? [];
    return [token, ...expansions];
  });
}

type StringOpportunityField =
  | 'title'
  | 'summary'
  | 'noticeNumber'
  | 'qualification'
  | 'category'
  | 'region'
  | 'slug'
  | 'externalId';

function buildBoundaryVariants(
  field: StringOpportunityField,
  term: string,
): Prisma.OpportunityWhereInput[] {
  const needsBoundary = term.length <= 4 && !term.includes(' ') && /^[a-z0-9]+$/i.test(term);
  if (!needsBoundary) {
    return [{ [field]: { contains: term, mode: 'insensitive' } }];
  }

  return [
    { [field]: { equals: term, mode: 'insensitive' } },
    { [field]: { startsWith: `${term} `, mode: 'insensitive' } },
    { [field]: { startsWith: `${term}-`, mode: 'insensitive' } },
    { [field]: { startsWith: `${term}:`, mode: 'insensitive' } },
    { [field]: { startsWith: `${term}/`, mode: 'insensitive' } },
    { [field]: { endsWith: ` ${term}`, mode: 'insensitive' } },
    { [field]: { endsWith: `-${term}`, mode: 'insensitive' } },
    { [field]: { endsWith: `/${term}`, mode: 'insensitive' } },
    { [field]: { contains: ` ${term} `, mode: 'insensitive' } },
    { [field]: { contains: `(${term})`, mode: 'insensitive' } },
    { [field]: { contains: `(${term} `, mode: 'insensitive' } },
    { [field]: { contains: ` ${term})`, mode: 'insensitive' } },
    { [field]: { contains: ` ${term}-`, mode: 'insensitive' } },
    { [field]: { contains: `-${term} `, mode: 'insensitive' } },
    { [field]: { contains: `-${term}-`, mode: 'insensitive' } },
    { [field]: { contains: ` ${term},`, mode: 'insensitive' } },
    { [field]: { contains: ` ${term}/`, mode: 'insensitive' } },
    { [field]: { contains: `/${term} `, mode: 'insensitive' } },
    { [field]: { contains: ` ${term}.`, mode: 'insensitive' } },
    { [field]: { contains: ` ${term}:`, mode: 'insensitive' } },
  ];
}

export function buildTokenSearchWhere(
  rawQuery: string,
  options: { includeAdminFields?: boolean } = {},
): Prisma.OpportunityWhereInput[] {
  const tokenGroups = expandSearchTokens(rawQuery);
  const conditions: Prisma.OpportunityWhereInput[] = [];

  for (const group of tokenGroups) {
    if (!options.includeAdminFields && group[0] === 'ssc') {
      conditions.push({ authority: { slug: { equals: 'ssc', mode: 'insensitive' } } });
      continue;
    }

    const fields: StringOpportunityField[] = options.includeAdminFields
      ? ['title', 'slug', 'externalId', 'noticeNumber', 'region', 'category']
      : ['title', 'summary', 'noticeNumber', 'qualification', 'category', 'region', 'slug'];

    conditions.push({
      OR: group.flatMap((term) => {
        const isShortWord = term.length <= 4 && !term.includes(' ') && /^[a-z0-9]+$/i.test(term);
        return [
          ...fields.flatMap((field) => buildBoundaryVariants(field, term)),
          isShortWord
            ? { authority: { shortName: { equals: term, mode: 'insensitive' } } }
            : { authority: { shortName: { contains: term, mode: 'insensitive' } } },
          isShortWord
            ? { authority: { name: { startsWith: `${term} `, mode: 'insensitive' } } }
            : { authority: { name: { contains: term, mode: 'insensitive' } } },
          isShortWord
            ? { authority: { slug: { equals: term, mode: 'insensitive' } } }
            : { authority: { slug: { contains: term, mode: 'insensitive' } } },
        ];
      }),
    });
  }

  return conditions;
}
