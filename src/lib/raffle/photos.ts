import type { Prisma } from '@prisma/client';

export const MAX_RAFFLE_PHOTOS = 8;
export const MAX_CAPTION = 80;

export type RafflePhotoInput = { url: string; caption: string | null };
export type RafflePhoto = RafflePhotoInput & { width: number | null; height: number | null; transparent: boolean };

/** Reemplaza todas las fotos del sorteo, en el orden recibido. Va dentro de la misma transacción que el sorteo. */
export async function replaceRafflePhotos(tx: Prisma.TransactionClient, raffleId: string, photos: RafflePhoto[]): Promise<void> {
  await tx.raffle_photos.deleteMany({ where: { raffle_id: raffleId } });
  if (photos.length === 0) return;
  await tx.raffle_photos.createMany({
    data: photos.map((photo, position) => ({
      raffle_id: raffleId, url: photo.url, caption: photo.caption, position, width: photo.width, height: photo.height, transparent: photo.transparent,
    })),
  });
}
