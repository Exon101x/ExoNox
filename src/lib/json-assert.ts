const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export type JsonPathSegment = string | number;

export interface JsonAssertionResult {
  matched: boolean;
  actualValue: string;
  errorMessage: string;
}

/**
 * Safely parses a dotted / bracketed JSON path such as:
 *   "status", "$.status", "data.healthy", "services[0].ok", "meta['build-id']"
 * Rejects prototype-polluting keys and excessive nesting.
 */
export function parseJsonPath(rawPath: string): { segments: JsonPathSegment[]; error?: string } {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { segments: [], error: 'JSON path is empty.' };
  }
  if (trimmed.length > 200) {
    return { segments: [], error: 'JSON path exceeds 200 characters.' };
  }

  let cursor = trimmed;
  if (cursor.startsWith('$.')) {
    cursor = cursor.slice(2);
  } else if (cursor === '$') {
    return { segments: [] };
  } else if (cursor.startsWith('$[')) {
    cursor = cursor.slice(1);
  }

  const segments: JsonPathSegment[] = [];
  let i = 0;

  while (i < cursor.length) {
    if (segments.length >= 12) {
      return { segments: [], error: 'JSON path nesting exceeds maximum depth (12).' };
    }
    const ch = cursor[i];
    if (ch === '.') {
      i++;
      if (i >= cursor.length || cursor[i] === '.') {
        return { segments: [], error: 'Invalid dot syntax in JSON path.' };
      }
      continue;
    }
    if (ch === '[') {
      const closeIdx = cursor.indexOf(']', i + 1);
      if (closeIdx === -1) {
        return { segments: [], error: 'Unclosed bracket in JSON path.' };
      }
      const inside = cursor.slice(i + 1, closeIdx).trim();
      if (/^\d+$/.test(inside)) {
        const idx = Number(inside);
        if (!Number.isSafeInteger(idx) || idx < 0 || idx > 1000) {
          return { segments: [], error: 'Array index out of range in JSON path.' };
        }
        segments.push(idx);
      } else if (
        (inside.startsWith('"') && inside.endsWith('"')) ||
        (inside.startsWith("'") && inside.endsWith("'"))
      ) {
        const key = inside.slice(1, -1);
        if (!key || FORBIDDEN_SEGMENTS.has(key)) {
          return { segments: [], error: 'Disallowed key in JSON path.' };
        }
        segments.push(key);
      } else {
        return { segments: [], error: 'Bracket expression must be an index or quoted key.' };
      }
      i = closeIdx + 1;
      continue;
    }

    let end = i;
    while (end < cursor.length && cursor[end] !== '.' && cursor[end] !== '[') {
      end++;
    }
    const key = cursor.slice(i, end).trim();
    if (!key) {
      return { segments: [], error: 'Empty segment in JSON path.' };
    }
    if (FORBIDDEN_SEGMENTS.has(key)) {
      return { segments: [], error: 'Disallowed key in JSON path.' };
    }
    segments.push(key);
    i = end;
  }

  return { segments };
}

function formatJsonPreview(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'string') return value.slice(0, 120);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value).slice(0, 120);
  } catch {
    return '[unserializable]';
  }
}

export function extractJsonPathValue(root: unknown, segments: JsonPathSegment[]): { found: boolean; value: unknown } {
  let current: unknown = root;
  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return { found: false, value: undefined };
    }
    if (typeof segment === 'number') {
      if (!Array.isArray(current) || segment < 0 || segment >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[segment];
    } else {
      if (FORBIDDEN_SEGMENTS.has(segment)) {
        return { found: false, value: undefined };
      }
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return { found: false, value: undefined };
      }
      current = (current as Record<string, unknown>)[segment];
    }
  }
  return { found: true, value: current };
}

/**
 * Evaluates a JSON path assertion against a raw HTTP response body.
 * - If expectedValue is provided (non-empty), compares stringified value strictly.
 * - If expectedValue is omitted/empty, requires the path to exist and be truthy / non-null.
 */
export function evaluateJsonAssertion(
  bodyText: string,
  jsonPath: string,
  expectedValue = '',
): JsonAssertionResult {
  const { segments, error } = parseJsonPath(jsonPath);
  if (error) {
    return { matched: false, actualValue: '', errorMessage: error };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return {
      matched: false,
      actualValue: '',
      errorMessage: 'Response body is not valid JSON.',
    };
  }

  const { found, value } = extractJsonPathValue(parsed, segments);
  if (!found) {
    return {
      matched: false,
      actualValue: 'missing',
      errorMessage: `JSON path "${jsonPath}" not found in response.`,
    };
  }

  const actualString =
    typeof value === 'string'
      ? value
      : value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : (() => {
            try {
              return JSON.stringify(value);
            } catch {
              return '';
            }
          })();

  const expected = expectedValue.trim();
  if (!expected) {
    const ok = value !== null && value !== undefined && value !== false && value !== '';
    return {
      matched: ok,
      actualValue: formatJsonPreview(value),
      errorMessage: ok ? '' : `JSON path "${jsonPath}" returned empty/false value (${formatJsonPreview(value)}).`,
    };
  }

  if (actualString === expected) {
    return {
      matched: true,
      actualValue: formatJsonPreview(value),
      errorMessage: '',
    };
  }

  return {
    matched: false,
    actualValue: formatJsonPreview(value),
    errorMessage: `JSON path "${jsonPath}" returned "${formatJsonPreview(value)}", expected "${expected.slice(0, 80)}".`,
  };
}
