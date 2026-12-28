import { createClient } from "@supabase/supabase-js";

export function createStorage(config) {
  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const bucket = config.storageBucket;
  return {
    bucket,
    async uploadProductImage(buffer, mimeType, objectName) {
      const { data, error } = await client.storage
        .from(bucket)
        .upload(objectName, buffer, { contentType: mimeType, upsert: false });
      if (error) throw new Error("Falha no upload da imagem: " + error.message);
      return data.path;
    },
    async deleteObject(objectPath) {
      const { error } = await client.storage.from(bucket).remove([objectPath]);
      if (error) throw new Error("Falha ao remover objeto antigo: " + error.message);
    },
    publicUrl(objectPath) {
      return client.storage.from(bucket).getPublicUrl(objectPath).data.publicUrl;
    }
  };
}
