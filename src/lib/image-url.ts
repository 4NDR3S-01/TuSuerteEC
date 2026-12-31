/** Anchos en que se sirven las fotos. Sin dependencias de servidor: lo usan también los componentes. */
export const IMAGE_WIDTHS = [480, 960, 1600, 2400] as const;
/** Ancho del archivo liviano con que empieza la foto principal en el celular */
export const START_WIDTH = 960;

/** Las fotos antiguas o externas no son archivos propios: se sirven tal cual, sin anchos */
export const isOwnImage = (url: string): boolean => url.startsWith('/api/files/');

export function imageSrc(url: string, width: (typeof IMAGE_WIDTHS)[number]): string {
  return `${url}?w=${width}`;
}

export function imageSrcSet(url: string): string {
  return IMAGE_WIDTHS.map((width) => `${imageSrc(url, width)} ${width}w`).join(', ');
}
