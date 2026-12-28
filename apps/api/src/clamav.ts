import net from "node:net";

export class MalwareDetectedError extends Error {
  constructor(message = "Malware detected") { super(message); this.name = "MalwareDetectedError"; }
}

export class MalwareScannerUnavailableError extends Error {
  constructor(message = "Malware scanner unavailable") { super(message); this.name = "MalwareScannerUnavailableError"; }
}

export function scanBufferWithClamAV(
  buffer: Buffer,
  host = process.env.CLAMAV_HOST ?? "clamav",
  port = Number(process.env.CLAMAV_PORT ?? 3310),
  timeoutMs = 180_000,
): Promise<void> {
  if (!buffer.length) return Promise.reject(new Error("Cannot scan an empty file"));
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let response = "";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    socket.setTimeout(timeoutMs, () => finish(new MalwareScannerUnavailableError("ClamAV scan timed out")));
    socket.once("error", () => finish(new MalwareScannerUnavailableError()));
    socket.once("close", () => {
      if (!settled) finish(new MalwareScannerUnavailableError("ClamAV closed the scan connection without a result"));
    });
    socket.on("data", (chunk: Buffer) => {
      response += chunk.toString("utf8");
      if (!response.includes("\0") && !response.includes("\n")) return;
      const result = response.replace(/[\0\r\n]+$/, "").trim();
      if (result.endsWith(": OK")) return finish();
      if (result.includes(" FOUND")) return finish(new MalwareDetectedError());
      finish(new MalwareScannerUnavailableError("ClamAV returned an unexpected scan result"));
    });
    socket.once("connect", () => {
      socket.write(Buffer.from("zINSTREAM\0"));
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
        const header = Buffer.allocUnsafe(4);
        header.writeUInt32BE(chunk.length, 0);
        socket.write(header);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
  });
}
