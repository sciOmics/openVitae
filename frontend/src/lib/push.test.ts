import { describe, expect, it } from "vitest";
import { keyBytes } from "./push";

describe("keyBytes", () => {
  it("reads the server's key: base64url, without padding", () => {
    expect([...keyBytes("BP-_AQ")]).toEqual([0x04, 0xff, 0xbf, 0x01]);
  });
});
