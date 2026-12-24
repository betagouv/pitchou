import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Capture command instantiations and the client `.send` calls.
const sendMock = vi.fn();
const putCtor = vi.fn();

vi.mock("@aws-sdk/client-s3", () => {
  class PutObjectCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
      putCtor(input);
    }
  }
  class GetObjectCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class DeleteObjectCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class S3Client {
    send = sendMock;
    constructor(_options: unknown) {}
  }
  return {
    PutObjectCommand,
    CopyObjectCommand: GetObjectCommand,
    GetObjectCommand,
    HeadObjectCommand: GetObjectCommand,
    ListObjectsV2Command: GetObjectCommand,
    DeleteObjectCommand,
    S3Client,
  };
});

const TEST_BUCKET = "test-bucket";

beforeEach(() => {
  process.env.S3_BUCKET = TEST_BUCKET;
  sendMock.mockReset();
  putCtor.mockReset();
  vi.resetModules();
});

afterEach(() => {
  delete process.env.S3_BUCKET;
});

describe("putObject", () => {
  it('defaults the content-type to "application/octet-stream" when missing', async () => {
    sendMock.mockResolvedValue({});
    const { putObject } = await import("./objectStorage.ts");
    await putObject("files/a", Buffer.from(""));
    expect(putCtor.mock.calls[0][0].ContentType).toBe("application/octet-stream");
  });
});

it.each(["headObject", "getObject", "deleteObject"] as const)(
  "passes the caller's abort signal to S3 for %s",
  async (operation) => {
    sendMock.mockResolvedValue({ Body: Buffer.alloc(0) });
    const storage = await import("./objectStorage.ts");
    const { signal } = new AbortController();
    await storage[operation]("pending/a", signal);
    expect(sendMock.mock.calls[0][1].abortSignal).toBe(signal);
  },
);

it("passes the copy deadline to S3", async () => {
  const { copyObject } = await import("./objectStorage.ts");
  const { signal } = new AbortController();
  await copyObject("pending/a", "changelog/7/a", signal);
  expect(sendMock.mock.calls[0][1].abortSignal).toBe(signal);
});

it("uses the same deadline on every page and stops pagination when it expires", async () => {
  const { listObjectMetadata } = await import("./objectStorage.ts");
  const controller = new AbortController();
  sendMock.mockResolvedValueOnce({ IsTruncated: true, NextContinuationToken: "second" });
  sendMock.mockImplementationOnce(async () => {
    controller.abort();
    return { IsTruncated: true, NextContinuationToken: "third" };
  });
  await expect(listObjectMetadata("changelog/7/", controller.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(sendMock).toHaveBeenCalledTimes(2);
  for (const [, options] of sendMock.mock.calls)
    expect(options.abortSignal).toBe(controller.signal);
});

describe("getObject", () => {
  it("throws when the response has no body", async () => {
    sendMock.mockResolvedValue({ Body: undefined });
    const { getObject } = await import("./objectStorage.ts");
    await expect(getObject("files/missing")).rejects.toThrow(/no body/iu);
  });
});

describe("getBucket", () => {
  it("throws when S3_BUCKET is not set", async () => {
    delete process.env.S3_BUCKET;
    const { getBucket } = await import("./objectStorage.ts");
    expect(() => getBucket()).toThrow(/S3_BUCKET/u);
  });
});
