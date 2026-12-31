-- Contenido de los archivos subidos cuando el servidor no tiene disco propio (Vercel)
CREATE TABLE "upload_files" (
    "file_name" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "upload_files_pkey" PRIMARY KEY ("file_name")
);

ALTER TABLE "upload_files" ADD CONSTRAINT "upload_files_file_name_fkey" FOREIGN KEY ("file_name") REFERENCES "uploads"("file_name") ON DELETE CASCADE ON UPDATE CASCADE;
