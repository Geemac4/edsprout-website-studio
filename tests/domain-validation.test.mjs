import test from "node:test";
import assert from "node:assert/strict";
import { normalizeHostname, buildDnsVerificationRecord } from "../src/domain-validation.js";

test("normalizes case, whitespace, trailing dot and internationalized hostnames", () => {
  assert.equal(normalizeHostname("  WWW.Example.COM. "), "www.example.com");
  assert.equal(normalizeHostname("münchen.example"), "xn--mnchen-3ya.example");
});

test("rejects URLs, paths, ports, IPs, localhost and malformed labels", () => {
  for (const value of [
    "https://example.com", "example.com/path", "example.com:8443",
    "127.0.0.1", "localhost", "-bad.example", "bad-.example",
    "two..labels.example", "example", "user@example.com"
  ]) assert.throws(() => normalizeHostname(value));
});

test("builds a DNS TXT verification record without storing or exposing domain ownership elsewhere", () => {
  const token = "a".repeat(64);
  assert.deepEqual(buildDnsVerificationRecord("WWW.Example.com", token), {
    type: "TXT",
    name: "_edsprout-verify.www.example.com",
    value: `edsprout-domain-verification=${token}`
  });
  assert.throws(() => buildDnsVerificationRecord("example.com", "not-a-token"));
});
