import test from "node:test";
import assert from "node:assert/strict";
import {
  createOrFindCloudflareHostname, getCloudflareHostname, deleteCloudflareHostname,
  lookupCnameTargets, isCloudflareHostnameReady
} from "../src/cloudflare-saas.js";

const env = {
  CLOUDFLARE_API_TOKEN: "test-token-that-is-long-enough",
  CLOUDFLARE_ZONE_ID: "a".repeat(32),
  CLOUDFLARE_SAAS_TARGET: "customers.edsprout.example"
};

test("refuses Cloudflare calls until all provider configuration is present", async () => {
  await assert.rejects(
    createOrFindCloudflareHostname({}, { id: "domain-a", hostname: "www.example.com" }, async () => {
      throw new Error("network must not be called");
    }),
    error => error.code === "CLOUDFLARE_NOT_CONFIGURED" && error.status === 503
  );
});

test("creates a TXT-validated custom hostname and returns DNS instructions", async () => {
  const calls = [];
  const result = await createOrFindCloudflareHostname(env, {
    id: "domain-a", hostname: "www.example.com"
  }, async (url, options) => {
    calls.push({ url: String(url), options });
    if (options.method === "GET") return new Response(JSON.stringify({ success: true, result: [] }));
    return new Response(JSON.stringify({
      success: true,
      result: {
        id: "cf-host-a", hostname: "www.example.com", status: "pending",
        custom_metadata: { edsprout_domain_id: "domain-a" },
        ssl: {
          status: "pending_validation",
          validation_records: [{ txt_name: "_acme-challenge.www.example.com", txt_value: "certificate-token" }]
        },
        ownership_verification: { type: "txt", name: "_cf-custom-hostname.www.example.com", value: "ownership-token" }
      }
    }));
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, "POST");
  assert.equal(calls[1].options.headers.authorization, "Bearer " + env.CLOUDFLARE_API_TOKEN);
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.ssl.method, "txt");
  assert.equal(body.custom_metadata.edsprout_domain_id, "domain-a");
  assert.equal(result.providerHostnameId, "cf-host-a");
  assert.equal(result.validationRecords[0].value, "certificate-token");
  assert.equal(result.ownershipVerification.value, "ownership-token");
  assert.equal(result.cname.value, env.CLOUDFLARE_SAAS_TARGET);
});

test("reuses an existing provider hostname only when its EdSprout domain ID matches", async () => {
  await assert.rejects(
    createOrFindCloudflareHostname(env, { id: "domain-a", hostname: "www.example.com" }, async () =>
      new Response(JSON.stringify({
        success: true,
        result: [{
          id: "cf-host-other", hostname: "www.example.com",
          custom_metadata: { edsprout_domain_id: "another-domain" }
        }]
      }))
    ),
    error => error.code === "CLOUDFLARE_HOSTNAME_CONFLICT"
  );
});

test("reads separate hostname and certificate readiness states", async () => {
  const result = await getCloudflareHostname(env, "cf-host-a", async url => {
    assert.match(String(url), /custom_hostnames\/cf-host-a$/);
    return new Response(JSON.stringify({
      success: true,
      result: {
        id: "cf-host-a", hostname: "www.example.com", status: "active",
        ssl: { status: "active", validation_records: [] }
      }
    }));
  });
  assert.equal(result.hostnameStatus, "active");
  assert.equal(result.certificateStatus, "active");
});

test("reads CNAME targets and requires hostname, certificate and DNS to be ready", async () => {
  const targets = await lookupCnameTargets("www.example.com", async url => {
    assert.match(String(url), /type=CNAME/);
    return new Response(JSON.stringify({
      Status: 0, Answer: [{ type: 5, data: "customers.edsprout.example." }]
    }));
  });
  assert.deepEqual(targets, ["customers.edsprout.example"]);
  const ready = {
    hostnameStatus: "active",
    certificateStatus: "active"
  };
  assert.equal(isCloudflareHostnameReady(ready, targets, "www.example.com", env.CLOUDFLARE_SAAS_TARGET), true);
  assert.equal(isCloudflareHostnameReady({ ...ready, certificateStatus: "pending" }, targets, "www.example.com", env.CLOUDFLARE_SAAS_TARGET), false);
  assert.equal(isCloudflareHostnameReady(ready, [], "www.example.com", env.CLOUDFLARE_SAAS_TARGET), false);
});


test("deletes a provider hostname through the documented Cloudflare endpoint", async () => {
  let request;
  const result = await deleteCloudflareHostname(env, "cf-host-to-remove", async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({ success: true, result: { id: "cf-host-to-remove" } }));
  });
  assert.equal(request.options.method, "DELETE");
  assert.match(request.url, /\/zones\/[a-f0-9]{32}\/custom_hostnames\/cf-host-to-remove$/);
  assert.equal(request.options.headers.authorization, "Bearer " + env.CLOUDFLARE_API_TOKEN);
  assert.deepEqual(result, { deleted: true, alreadyAbsent: false });
});

test("treats a provider 404 as an already-completed deletion on retry", async () => {
  const result = await deleteCloudflareHostname(env, "cf-host-gone", async () =>
    new Response(JSON.stringify({ success: false, result: null, errors: [{ code: 7003, message: "Not found" }] }), { status: 404 })
  );
  assert.deepEqual(result, { deleted: true, alreadyAbsent: true });
});
