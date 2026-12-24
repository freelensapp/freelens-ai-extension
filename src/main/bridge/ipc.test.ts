import { describe, expect, it } from "vitest";
import { connectionForFrame } from "./ipc";

const connection = { port: 4242, token: "secret" };

describe("connectionForFrame", () => {
  it.each(["https://c1.renderer.freelens.app:9443", "https://0a1b-2c.renderer.freelens.app"])(
    "gives the connection to the cluster frame %s",
    (origin) => {
      expect(connectionForFrame({ senderFrame: { origin } }, connection)).toEqual(connection);
    },
  );

  it.each([
    "https://renderer.freelens.app:9443",
    "http://c1.renderer.freelens.app:9443",
    "https://c1.renderer.freelens.app.evil.example",
    "https://evil.example",
    "file://",
    "null",
  ])("refuses the frame %s", (origin) => {
    expect(connectionForFrame({ senderFrame: { origin } }, connection)).toBeNull();
  });

  it("refuses an event without a sender frame", () => {
    expect(connectionForFrame({ senderFrame: null }, connection)).toBeNull();
  });
});
