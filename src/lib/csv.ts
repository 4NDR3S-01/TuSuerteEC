/**
 * Genera CSV seguro: escapa comillas y neutraliza celdas que una hoja de cálculo
 * interpretaría como fórmula (=, +, -, @), evitando la inyección de fórmulas.
 */
export function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const cell = (value: string | number | null | undefined) => {
    let text = value === null || value === undefined ? '' : String(value);
    // Un monto negativo no es una fórmula: debe seguir siendo un número
    if (/^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '﻿' + [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}
