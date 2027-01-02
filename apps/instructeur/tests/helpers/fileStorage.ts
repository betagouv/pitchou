import { randomUUID } from "node:crypto";
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getTestS3 } from "../setup/s3.ts";
import { pendingKey, type UploadScope, type ScopedUpload } from "@pitchou/server/pendingUpload.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

export async function s3HasKey(key: string): Promise<boolean> {
  const { client, bucket } = await getTestS3();
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (error) {
    if (error instanceof S3ServiceException && ["NotFound", "NoSuchKey"].includes(error.name)) {
      return false;
    }
    throw error;
  }
}

export async function readS3Body(key: string): Promise<string> {
  const { client, bucket } = await getTestS3();
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!response.Body) throw new Error(`Missing S3 body for ${key}`);
  return response.Body.transformToString();
}

const testScope: UploadScope = { app: "admin", userId: 1 };

/**
 * Seed a scoped object for tests that call storage helpers directly.
 */
export async function putPendingUpload(
  bytes: Buffer | string,
  name: string,
  mediaType = "application/pdf",
  scope: UploadScope = testScope,
): Promise<ScopedUpload> {
  const { client, bucket } = await getTestS3();
  const id = randomUUID() as FileId;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: pendingKey(id, scope),
      Body: bytes,
      ContentType: mediaType,
    }),
  );
  return { id, name, scope };
}

/** HTTP requests only send the public reference. The server derives the scope independently. */
export function browserUploads(userId: number, dossier?: number) {
  const scope: UploadScope =
    dossier === undefined ? { app: "admin", userId } : { app: "instructeur", userId, dossier };
  return {
    key: (id: string) => pendingKey(id, scope),
    async put(bytes: Buffer | string, name: string, mediaType?: string) {
      const { id } = await putPendingUpload(bytes, name, mediaType, scope);
      return { id, name };
    },
  };
}
