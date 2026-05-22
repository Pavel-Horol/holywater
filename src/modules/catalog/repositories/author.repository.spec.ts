import { AuthorRepository } from './author.repository';
import { NormalizedSearchArgs } from '../types/normalized-search-args.type';

// ---------- helpers ----------

interface QbMock {
  andWhere: jest.Mock;
  orderBy: jest.Mock;
  skip: jest.Mock;
  take: jest.Mock;
  getManyAndCount: jest.Mock;
  // sub-query chain used inside hasFilters branch
  subQuery: jest.Mock;
  select: jest.Mock;
  from: jest.Mock;
  where: jest.Mock;
  innerJoin: jest.Mock;
  getQuery: jest.Mock;
}

function makeQb(): QbMock {
  const qb: Partial<QbMock> = {};
  qb.andWhere = jest.fn(() => qb);
  qb.orderBy = jest.fn(() => qb);
  qb.skip = jest.fn(() => qb);
  qb.take = jest.fn(() => qb);
  qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
  qb.subQuery = jest.fn(() => qb);
  qb.select = jest.fn(() => qb);
  qb.from = jest.fn(() => qb);
  qb.where = jest.fn(() => qb);
  qb.innerJoin = jest.fn(() => qb);
  qb.getQuery = jest.fn(() => '(SELECT 1 FROM "books" "b" WHERE ...)');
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

function findCall(qb: QbMock, needle: string | RegExp) {
  const re = typeof needle === 'string' ? new RegExp(needle) : needle;
  return (qb.andWhere.mock.calls as [string, Record<string, unknown>][]).find(
    ([sql]) => re.test(sql),
  );
}

// ---------- suite ----------

describe('AuthorRepository.search (unit, mocked QueryBuilder)', () => {
  let qb: QbMock;
  let repoMock: {
    createQueryBuilder: jest.Mock;
    manager: { createQueryBuilder: jest.Mock };
  };
  let authorRepo: AuthorRepository;

  beforeEach(() => {
    qb = makeQb();
    repoMock = {
      createQueryBuilder: jest.fn(() => qb),
      manager: { createQueryBuilder: jest.fn(() => qb) },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    authorRepo = new AuthorRepository(repoMock as any);
  });

  it('returns early when neither query nor filters are set', async () => {
    const result = await authorRepo.search(makeNormalized());
    expect(result).toEqual({ items: [], total: 0 });
    expect(repoMock.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('adds an FTS andWhere with :q when hasQuery is true', async () => {
    await authorRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
      }),
    );
    const ftsCall = findCall(qb, 'websearch_to_tsquery');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![1]).toMatchObject({ q: 'tolstoy', prefixQ: 'tolstoy:*' });
  });

  it('omits the prefix branch when prefixQuery is null', async () => {
    await authorRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: null,
      }),
    );
    const ftsCall = findCall(qb, 'websearch_to_tsquery');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![1]).not.toHaveProperty('prefixQ');
  });

  it('adds per-token ILIKE branches against author.name and author.bio', async () => {
    await authorRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'leo tolstoy',
        tokens: ['leo', 'tolstoy'],
        prefixQuery: 'leo:* & tolstoy:*',
      }),
    );
    const ftsCall = findCall(qb, 'ILIKE');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![0]).toContain('author.name ILIKE :ilike0');
    expect(ftsCall![0]).toContain('author.bio ILIKE :ilike0');
    expect(ftsCall![1]).toMatchObject({
      ilike0: '%leo%',
      ilike1: '%tolstoy%',
    });
  });

  it('escapes ILIKE wildcards in tokens', async () => {
    await authorRepo.search(
      makeNormalized({
        hasQuery: true,
        query: '50%off',
        tokens: ['50%off'],
        prefixQuery: null,
      }),
    );
    const ftsCall = findCall(qb, 'ILIKE');
    expect(ftsCall).toBeDefined();
    expect(ftsCall![1].ilike0).toBe('%50\\%off%');
  });

  it('adds an EXISTS sub-query against books when hasFilters is set', async () => {
    await authorRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { genre: 'fiction', publicationYearFrom: 1900 },
      }),
    );
    const existsCall = findCall(qb, '^EXISTS ');
    expect(existsCall).toBeDefined();
    expect(existsCall![1]).toEqual({ genre: 'fiction', yFrom: 1900 });
    // sub-query was constructed through the manager
    expect(repoMock.manager.createQueryBuilder).toHaveBeenCalled();
  });

  it('joins the genre table inside the EXISTS sub-query only when filters.genre is set', async () => {
    await authorRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { genre: 'fiction' },
      }),
    );
    expect(qb.innerJoin).toHaveBeenCalled();
  });

  it('does not innerJoin genre inside EXISTS when only year filters are set', async () => {
    await authorRepo.search(
      makeNormalized({
        hasFilters: true,
        filters: { publicationYearFrom: 1900 },
      }),
    );
    expect(qb.innerJoin).not.toHaveBeenCalled();
  });

  it('orders by author.name ASC regardless of query/filter combination', async () => {
    await authorRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
      }),
    );
    expect(qb.orderBy).toHaveBeenCalledWith('author.name', 'ASC');
  });

  it('uses authorsPagination for skip/take (not booksPagination)', async () => {
    await authorRepo.search(
      makeNormalized({
        hasQuery: true,
        query: 'tolstoy',
        tokens: ['tolstoy'],
        prefixQuery: 'tolstoy:*',
        booksPagination: { page: 5, pageSize: 50 }, // must be ignored
        authorsPagination: { page: 2, pageSize: 15 },
      }),
    );
    expect(qb.skip).toHaveBeenCalledWith(15); // (2-1) * 15
    expect(qb.take).toHaveBeenCalledWith(15);
    expect(qb.take).not.toHaveBeenCalledWith(50);
  });
});
