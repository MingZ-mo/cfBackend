const SAFE_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function assertSafeIdentifier(identifier) {
  if (!SAFE_IDENTIFIER_RE.test(identifier)) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }
}

/**
 * Pick only whitelisted defined properties from input object.
 */
export function pickAllowedColumns(data, allowedColumns) {
  const source = data && typeof data === "object" ? data : {};
  const picked = {};
  for (const column of allowedColumns) {
    assertSafeIdentifier(column);
    if (
      Object.prototype.hasOwnProperty.call(source, column) &&
      source[column] !== undefined
    ) {
      picked[column] = source[column];
    }
  }
  return picked;
}

/**
 * Build a parameterized INSERT statement from whitelisted columns.
 */
export function buildParameterizedInsert(table, data, allowedColumns) {
  assertSafeIdentifier(table);
  const fields = pickAllowedColumns(data, allowedColumns);
  const columns = Object.keys(fields);
  if (columns.length === 0) {
    throw new Error(`Không có dữ liệu hợp lệ để chèn vào ${table}`);
  }

  const columnList = columns.map((col) => `\`${col}\``).join(", ");
  const placeholders = columns.map(() => "?").join(", ");
  return {
    sql: `INSERT INTO \`${table}\` (${columnList}) VALUES (${placeholders})`,
    values: columns.map((col) => fields[col]),
  };
}

/**
 * Build a parameterized UPDATE statement from whitelisted columns.
 * Returns null if no allowed columns were provided.
 */
export function buildParameterizedUpdate(
  table,
  idColumn,
  idValue,
  data,
  allowedColumns,
) {
  assertSafeIdentifier(table);
  assertSafeIdentifier(idColumn);
  const fields = pickAllowedColumns(data, allowedColumns);
  const columns = Object.keys(fields);
  if (columns.length === 0) {
    return null;
  }

  const assignments = columns.map((col) => `\`${col}\` = ?`).join(", ");
  return {
    sql: `UPDATE \`${table}\` SET ${assignments} WHERE \`${idColumn}\` = ?`,
    values: [...columns.map((col) => fields[col]), idValue],
  };
}
