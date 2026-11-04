// Quote every cell; neutralize spreadsheet formulas in catalog text.
export function reportCsv(columns, rows) {
  const cell = value => {
    let text = value == null ? '' : String(value);
    if (typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return '\uFEFF' + [columns.map(([, label]) => cell(label)).join(','),
    ...rows.map(row => columns.map(([key]) => cell(row[key])).join(','))].join('\r\n') + '\r\n';
}
