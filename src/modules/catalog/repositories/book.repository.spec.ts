import { BookRepository } from './book.repository';
import { NormalizedSearchArgs } from '../types/normalized-search-args.type';

// ---------- helpers ----------

interface QbMock {
  leftJoin: jest.Mock;
  andWhere: jest.Mock;
  addSelect: jest.Mock;
  orderBy: jest.Mock;
  addOrderBy: jest.Mock;
  skip: jest.Mock;
  take: jest.Mock;
  getManyAndCount: jest.Mock;
}

function makeQb(): QbMock {
  const qb: Partial<QbMock> = {};
  qb.leftJoin = jest.fn(() => qb);
  qb.andWhere = jest.fn(() => qb);
  qb.addSelect = jest.fn(() => qb);
  qb.orderBy = jest.fn(() => qb);
  qb.addOrderBy = jest.fn(() => qb);
  qb.skip = jest.fn(() => qb);
  qb.take = jest.fn(() => qb);
  qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
  return qb as QbMock;
}

function makeNormalized(
  overrides: Partial<NormalizedSearchArgs> = {},
): NormalizedSearchArgs {
  return {
    query: '',
    hasQuery: false,
    prefixQuery: null,
    tokens: [],
    filters: {},
    hasFilters: false,
    booksPagination: { page: 1, pageSize: 20 },
    authorsPagination: { page: 1, pageSize: 20 },
    warnings: [],
    ...overrides,
  };
}

// `qb.andWhere` is called multiple times in a single search() invocation —
// once for FTS, once per filter, etc. Pick the call we want by SQL fragment.
function findCall(qb: QbMock, needle: string | RegExp) {
  const re = typeof needle === 'string' ? new RegExp(needle) : needle;
  return (qb.andWhere.mock.calls as [string, Record<string, unknown>][]).find(
    ([sql]) => re.test(sql),
  );
}

// ---------- suite ----------

describe('BookRepository.search (unit, mocked QueryBuilder)', () => {
  let qb: QbMock;
  let repoMock: {
    createQueryBuilder: jest.Mock;
    manager: { createQueryBuilder: jest.Mock };
  };
  let bookRepo: BookRepository;

  beforeEach(() => {
    qb = makeQb();
    repoMock = {
      createQueryBuilder: jest.fn(() => qb),
      manager: { createQueryBuilder: jest.fn(() => qb) },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    bookRepo = new BookRepository(repoMock as any);
  });

  it('returns early without touching the QueryBuilder when neither query nor filters are set', async () => {
    const result = await bookRepo.search(makeNormalized());
    expect(result).toEqual({ items: [], total: 0 });
    expect(repoMock.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('left-joins the genre table only when filters.genre is set', async () => {
    await bookRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { genre: 'fiction' },
      }),
    );
    expect(qb.leftJoin).toHaveBeenCalledWith('book.genre', 'genre');
    expect(findCall(qb, 'LOWER\\(genre\\.name\\) = :genre')).toBeDefined();
  });

  it('does not join genre when only year filters are set', async () => {
    await bookRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { publicationYearFrom: 1900 },
      }),
    );
    expect(qb.leftJoin).not.toHaveBeenCalled();
  });

  it('adds publication-year range clauses with the right params', async () => {
    await bookRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { publicationYearFrom: 1900, publicationYearTo: 2020 },
      }),
    );
    const from = findCall(qb, 'publicationYear >= :yFrom');
    const to = findCall(qb, 'publicationYear <= :yTo');
    expect(from?.[1]).toEqual({ yFrom: 1900 });
    expect(to?.[1]).toEqual({ yTo: 2020 });
  });

  it('omits the publicationYearTo clause when only From is provided', async () => {
    await bookRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { publicationYearFrom: 1900 },
      }),
    );
    expect(findCall(qb, 'publicationYear <= :yTo')).toBeUndefined();
  });

  it('includes the FTS prefix branch only when prefixQuery is set', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
      }),
    );
    const ftsCall = findCall(qb, 'websearch_to_tsquery');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![0]).toContain("to_tsquery('english', :prefixQ)");
    expect(ftsCall![1]).toMatchObject({ q: 'tolstoy', prefixQ: 'tolstoy:*' });
  });

  it('omits the FTS prefix branch when prefixQuery is null', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: null,
      }),
    );
    const ftsCall = findCall(qb, 'websearch_to_tsquery');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![0]).not.toContain(':prefixQ');
    expect(ftsCall![1]).not.toHaveProperty('prefixQ');
  });

  it('adds per-token ILIKE branches and exposes their patterns as :ilikeN params', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'leo tolstoy',
        tokens: ['leo', 'tolstoy'],
        prefixQuery: 'leo:* & tolstoy:*',
      }),
    );
    const ftsCall = findCall(qb, 'ILIKE');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![1]).toMatchObject({
      ilike0: '%leo%',
      ilike1: '%tolstoy%',
    });
  });

  it('escapes ILIKE wildcards in user-supplied tokens', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: '50%_off',
        tokens: ['50%_off'],
        prefixQuery: null,
      }),
    );
    const ftsCall = findCall(qb, 'ILIKE');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![1].ilike0).toBe('%50\\%\\_off%');
  });

  it('skips the ILIKE branch entirely when tokens is empty', async () => {
    // edge case: hasQuery=true but all tokens were stripped (e.g. single chars)
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'a b c',
        tokens: [],
        prefixQuery: null,
      }),
    );
    expect(findCall(qb, 'ILIKE')).toBeUndefined();
  });

  it('orders by ts_rank when hasQuery is true, by createdAt otherwise', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
      }),
    );
    expect(qb.addSelect).toHaveBeenCalled();
    expect(qb.orderBy).toHaveBeenCalledWith('rank', 'DESC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('book.createdAt', 'DESC');
  });

  it('orders by createdAt only when there is no text query', async () => {
    await bookRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { genre: 'fiction' },
      }),
    );
    expect(qb.addSelect).not.toHaveBeenCalled();
    expect(qb.orderBy).toHaveBeenCalledWith('book.createdAt', 'DESC');
    expect(qb.addOrderBy).not.toHaveBeenCalled();
  });

  it('translates booksPagination into skip/take', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
        booksPagination: { page: 3, pageSize: 25 },
      }),
    );
    expect(qb.skip).toHaveBeenCalledWith(50); // (3-1) * 25
    expect(qb.take).toHaveBeenCalledWith(25);
  });

  it('does not consult authorsPagination when paginating books', async () => {
    await bookRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
        booksPagination: { page: 1, pageSize: 10 },
        authorsPagination: { page: 5, pageSize: 50 }, // must be ignored
      }),
    );
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(qb.take).not.toHaveBeenCalledWith(50);
  });
});
