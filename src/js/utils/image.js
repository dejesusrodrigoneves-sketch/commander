import imageCompression from "browser-image-compression";

export const IMAGE_COMPRESSION_OPTIONS = Object.freeze({
  maxSizeMB: 0.25,
  maxWidthOrHeight: 1200,
  initialQuality: 0.82,
  fileType: "image/webp",
  useWebWorker: true
});

export async function compressProductImage(file) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Selecione uma imagem válida.");
  if (file.size > 10 * 1024 * 1024) throw new Error("A imagem original deve ter no máximo 10 MB.");
  return imageCompression(file, IMAGE_COMPRESSION_OPTIONS);
}
