import { Logger } from '@nestjs/common';
import { GraphQLError, GraphQLFormattedError } from 'graphql';

const logger = new Logger('GraphQL');

const SANITIZED_ORIGIN_NAMES = new Set([
  'QueryFailedError',
  'EntityNotFoundError',
  'TypeORMError',
  'OptimisticLockVersionMismatchError',
  'PessimisticLockTransactionRequiredError',
  'CannotCreateEntityIdMapError',
]);

function stripStacktrace(extensions: GraphQLFormattedError['extensions']) {
  const out: Record<string, unknown> = { ...(extensions ?? {}) };
  delete out.stacktrace;
  if (out.exception && typeof out.exception === 'object') {
    const exc = { ...(out.exception as Record<string, unknown>) };
    delete exc.stacktrace;
    out.exception = exc;
  }
  return out;
}

export function formatError(
  formatted: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const gqlError = error as GraphQLError | undefined;
  const original = gqlError?.originalError;

  logger.error(
    `${formatted.message} (path=${formatted.path?.join('.') ?? '-'})`,
    original instanceof Error ? original.stack : undefined,
  );

  const extensions = stripStacktrace(formatted.extensions);

  if (original && SANITIZED_ORIGIN_NAMES.has(original.constructor.name)) {
    return {
      ...formatted,
      message: 'Database error',
      extensions: { ...extensions, code: 'INTERNAL_SERVER_ERROR' },
    };
  }

  const hasStatus =
    typeof (original as { status?: unknown } | undefined)?.status === 'number';
  if (original && !hasStatus && !extensions.code) {
    return {
      ...formatted,
      message: 'Internal server error',
      extensions: { ...extensions, code: 'INTERNAL_SERVER_ERROR' },
    };
  }

  return { ...formatted, extensions };
}
