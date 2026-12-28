import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { MalwareDetectedError, scanBufferWithClamAV } from "./clamav.js";

async function fakeClamD(result: "OK" | "FOUND") {
  const server = createServer(socket => {
    let incoming = Buffer.alloc(0);
    socket.on("data", chunk => {
      incoming = Buffer.concat([incoming, chunk]);
      const commandEnd = incoming.indexOf(0);
      if (commandEnd < 0) return;
      let cursor = commandEnd + 1;
      while (cursor + 4 <= incoming.length) {
        const size = incoming.readUInt32BE(cursor);
        cursor += 4;
        if (size === 0) {
          socket.end(result === "OK" ? "stream: OK\0" : "stream: Eicar-Test-Signature FOUND\0");
          return;
        }
        if (cursor + size > incoming.length) return;
        cursor += size;
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fake ClamAV server did not bind");
  return { server, port: address.port };
}

test("ClamAV clean result accepts the file", async t => {
  const fake = await fakeClamD("OK");
  t.after(() => fake.server.close());
  await scanBufferWithClamAV(Buffer.from("clean-test"), "127.0.0.1", fake.port, 2000);
});

test("ClamAV malware result rejects the file", async t => {
  const fake = await fakeClamD("FOUND");
  t.after(() => fake.server.close());
  await assert.rejects(
    scanBufferWithClamAV(Buffer.from("eicar-test"), "127.0.0.1", fake.port, 2000),
    MalwareDetectedError,
  );
});

test("scanner connection failure is not treated as clean", async () => {
  await assert.rejects(scanBufferWithClamAV(Buffer.from("test"), "127.0.0.1", 1, 500));
});
