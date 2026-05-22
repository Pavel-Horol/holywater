import { BadRequestException, Logger } from '@nestjs/common';
import { GraphQLError, GraphQLFormattedError } from 'graphql';

import { formatError } from './format-error';

// formatError logs every error to the server-side Logger by design.
// Silence it here so the test output stays clean.
beforeAll(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation();
});

// Stand-ins for TypeORM error classes. formatError discriminates by
// `constructor.name`, so a plain subclass is enough — no TypeORM import.
class QueryFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueryFailedError';
  }
}
class EntityNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EntityNotFoundError';
  }
}

function wrap(original: Error | undefined, message = 'gql-wrapped'): unknown {
  // GraphQLError exposes `originalError` — that's what formatError reads.
  return Object.assign(new GraphQLError(message), { originalError: original });
}

function formattedFrom(
  original: Error | undefined,
  extensions?: Record<string, unknown>,
): GraphQLFormattedError {
  return {
    message: original?.message ?? 'gql-wrapped',
    path: ['someField'],
    extensions,
  };
}

describe('formatError', () => {
  describe('TypeORM errors', () => {
    it('replaces QueryFailedError message with "Database error"', () => {
      const original = new QueryFailedError(
        'duplicate key value violates unique constraint "UQ_user_email"',
      );
      const result = formatError(formattedFrom(original), wrap(original));
      expect(result.message).toBe('Database error');
      expect(result.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    });

    it('also sanitizes EntityNotFoundError', () => {
      const original = new EntityNotFoundError(
        'Could not find any entity of type "User"',
      );
      const result = formatError(formattedFrom(original), wrap(original));
      expect(result.message).toBe('Database error');
      expect(result.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    });

    it('does not leak SQL fragments or constraint names from QueryFailedError', () => {
      const original = new QueryFailedError(
        'duplicate key value violates unique constraint "UQ_user_email"',
      );
      const result = formatError(
        formattedFrom(original, { code: 'SOME_DB_CODE' }),
        wrap(original),
      );
      const serialized = JSON.stringify(result);
      expect(serialized).not.toMatch(/UQ_|constraint|duplicate key/i);
    });

    it('preserves path and locations on sanitized errors', () => {
      const original = new QueryFailedError('boom');
      const formatted: GraphQLFormattedError = {
        message: original.message,
        path: ['mutation', 'register'],
        locations: [{ line: 2, column: 3 }],
      };
      const result = formatError(formatted, wrap(original));
      expect(result.path).toEqual(['mutation', 'register']);
      expect(result.locations).toEqual([{ line: 2, column: 3 }]);
    });
  });

  describe('HttpException-based errors (pass-through, sans stacktrace)', () => {
    it('keeps BadRequestException message and code', () => {
      const original = new BadRequestException('publicationYearFrom <= To');
      const result = formatError(
        formattedFrom(original, {
          code: 'BAD_USER_INPUT',
          stacktrace: ['line 1', 'line 2'],
        }),
        wrap(original),
      );
      expect(result.message).toBe('publicationYearFrom <= To');
      expect(result.extensions?.code).toBe('BAD_USER_INPUT');
    });

    it('strips top-level stacktrace from extensions', () => {
      const original = new BadRequestException('bad');
      const result = formatError(
        formattedFrom(original, {
          code: 'BAD_USER_INPUT',
          stacktrace: ['line 1', 'line 2'],
        }),
        wrap(original),
      );
      expect(result.extensions?.stacktrace).toBeUndefined();
    });

    it('strips nested stacktrace inside extensions.exception', () => {
      const original = new BadRequestException('bad');
      const result = formatError(
        formattedFrom(original, {
          code: 'BAD_USER_INPUT',
          exception: {
            response: 'whatever',
            stacktrace: ['line 1', 'line 2'],
          },
        }),
        wrap(original),
      );
      const exc = result.extensions?.exception as Record<string, unknown>;
      expect(exc.stacktrace).toBeUndefined();
      expect(exc.response).toBe('whatever');
    });
  });

  describe('Unknown errors', () => {
    it('replaces a plain Error with no code with "Internal server error"', () => {
      const original = new Error('cryptic internal failure');
      const result = formatError(formattedFrom(original), wrap(original));
      expect(result.message).toBe('Internal server error');
      expect(result.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    });

    it('does not override when the formatted error already has a code', () => {
      const original = new Error('something');
      const result = formatError(
        formattedFrom(original, { code: 'CUSTOM_DOMAIN_CODE' }),
        wrap(original),
      );
      // pre-existing codes survive — only TypeORM names trigger sanitization
      expect(result.extensions?.code).toBe('CUSTOM_DOMAIN_CODE');
      expect(result.message).toBe(original.message);
    });
  });

  describe('Pure GraphQL errors (no originalError)', () => {
    it('passes through validation/schema errors unchanged except stacktrace', () => {
      const formatted: GraphQLFormattedError = {
        message: 'Cannot query field "foo" on type "Query".',
        extensions: {
          code: 'GRAPHQL_VALIDATION_FAILED',
          stacktrace: ['line 1'],
        },
      };
      const result = formatError(formatted, new GraphQLError(formatted.message));
      expect(result.message).toBe(formatted.message);
      expect(result.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');
      expect(result.extensions?.stacktrace).toBeUndefined();
    });
  });
});
