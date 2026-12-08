import { Storage } from "@google-cloud/storage";
import fs from "node:fs/promises";
import path from "node:path";

const LOCAL_STORAGE_ROOT = path.join(/*turbopackIgnore: true*/ process.cwd(), ".local-data", "storage");

const bucketName = () => {
  const name = process.env.GCS_BUCKET;
  if (!name) throw new Error("GCS_BUCKET is not set");
  return name;
};

const useLocalDevStorage = () => !process.env.GCS_BUCKET && process.env.NODE_ENV !== "production";

function localFilePath(objectPath: string): { filePath: string; metaPath: string } {
  const safe = path.normalize(objectPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.join(/*turbopackIgnore: true*/ LOCAL_STORAGE_ROOT, safe);
  return { filePath, metaPath: `${filePath}.meta.json` };
}

export async function uploadObject(objectPath: string, data: Buffer, contentType: string) {
  if (useLocalDevStorage()) {
    const { filePath, metaPath } = localFilePath(objectPath);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, data);
    await fs.writeFile(metaPath, JSON.stringify({ contentType }), "utf-8");
    return `local://${objectPath}`;
  }
  await new Storage().bucket(bucketName()).file(objectPath).save(data, { contentType, resumable: false });
  return `gs://${bucketName()}/${objectPath}`;
}

/** Reads an object from a gs://bucket/path or local://path URL that we previously saved. */
export async function readObject(url: string): Promise<{ data: Buffer; contentType: string }> {
  const localMatch = /^local:\/\/(.+)$/.exec(url);
  if (localMatch) {
    const { filePath, metaPath } = localFilePath(localMatch[1]);
    const [data, metaRaw] = await Promise.all([
      fs.readFile(filePath),
      fs.readFile(/*turbopackIgnore: true*/ metaPath, "utf-8").catch(() => "{}"),
    ]);
    const meta = JSON.parse(metaRaw) as { contentType?: string };
    return { data, contentType: meta.contentType || "application/octet-stream" };
  }

  const m = /^gs:\/\/([^/]+)\/(.+)$/.exec(url);
  if (!m || m[1] !== bucketName()) throw new Error("Unexpected storage path");
  const file = new Storage().bucket(m[1]).file(m[2]);
  const [[data], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
  return { data, contentType: (meta.contentType as string) || "application/octet-stream" };
}

/** Deletes an object stored at a local:// or gs:// URL. Ignores missing objects. */
export async function deleteObject(url: string): Promise<void> {
  const localMatch = /^local:\/\/(.+)$/.exec(url);
  if (localMatch) {
    const { filePath, metaPath } = localFilePath(localMatch[1]);
    await Promise.all([
      fs.unlink(filePath).catch(() => {}),
      fs.unlink(metaPath).catch(() => {}),
    ]);
    return;
  }

  const m = /^gs:\/\/([^/]+)\/(.+)$/.exec(url);
  if (!m || m[1] !== bucketName()) return;
  await new Storage().bucket(m[1]).file(m[2]).delete({ ignoreNotFound: true });
}
