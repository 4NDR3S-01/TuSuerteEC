/** Pone otro valor en la cifra de un texto ya formateado: «$1.500,00» con 20 da «$20,00». Conserva lo que la rodea. */
export function countText(text: string, value: number): string {
  return text.replace(/\d[\d.]*(?:,(\d+))?/, (_, decimals?: string) => {
    const [integer, fraction] = value.toFixed(decimals?.length ?? 0).split('.');
    const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return fraction ? `${grouped},${fraction}` : grouped;
  });
}
