import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";

// Capture command instantiations and the client `.send` calls.
const sendMock = vi.fn();
const putCtor = vi.fn();
const addMiddleware = vi.fn();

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
    middlewareStack = { add: addMiddleware };
    options: unknown;
    constructor(options: unknown) {
      this.options = options;
    }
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
  addMiddleware.mockReset();
  vi.resetModules();
});

afterEach(() => {
  delete process.env.S3_BUCKET;
});

describe("putObject", () => {
  it("limits connection and idle time only on server writes, with no total upload deadline", async () => {
    const { getObjectStorageClient, putObject } = await import("./objectStorage.ts");
    const shared = getObjectStorageClient();
    await putObject("files/a", Buffer.from("data"));
    await putObject("files/b", Buffer.from("data"));
    const [first, second] = sendMock.mock.contexts;
    expect(first).toBe(second);
    expect(first).not.toBe(shared);
    expect(shared).toHaveProperty("options", { forcePathStyle: true });
    expect(first).toHaveProperty("options", {
      forcePathStyle: true,
      requestHandler: { connectionTimeout: 20_000, socketTimeout: 60_000 },
    });
  });

  it("interrupts a stalled S3 response body after PUT headers arrive", async () => {
    const { putObject } = await import("./objectStorage.ts");
    await putObject("files/a", Buffer.from("data"));
    const [middleware, options] = addMiddleware.mock.calls[0];
    expect(options).toMatchObject({ step: "deserialize", priority: "low" });
    const socket = new Socket();
    const body = new IncomingMessage(socket);
    const destroy = vi.spyOn(body, "destroy").mockReturnThis();
    try {
      const result = { response: { body } };
      expect(await middleware(async () => result)({})).toBe(result);
      expect(socket.timeout).toBe(60_000);
      expect(destroy).not.toHaveBeenCalled();
      body.emit("timeout");
      expect(destroy).toHaveBeenCalledOnce();
    } finally {
      socket.destroy();
    }
  });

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
