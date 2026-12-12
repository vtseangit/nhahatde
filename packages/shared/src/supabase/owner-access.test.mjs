import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyOwnerProfile, ownerAccessRedirectPath } from "./owner-access.ts";

test("missing profiles require trusted setup rather than public self-registration", () => {
  assert.equal(classifyOwnerProfile(null), "needs_setup");
  assert.equal(ownerAccessRedirectPath({ status: "needs_setup", reason: "missing_profile" }), "/setup-required?reason=missing_profile");
});

test("only a database-backed owner role is authorized", () => {
  assert.equal(classifyOwnerProfile({ role: "owner" }), "owner");
  assert.equal(classifyOwnerProfile({ role: "customer" }), "forbidden");
  assert.equal(ownerAccessRedirectPath({ status: "forbidden" }), "/unauthorized");
});

test("unauthenticated and infrastructure-failure states remain distinct", () => {
  assert.equal(ownerAccessRedirectPath({ status: "unauthenticated" }), "/login");
  assert.equal(ownerAccessRedirectPath({ status: "unavailable", reason: "configuration" }), "/setup-required?reason=configuration");
  assert.equal(ownerAccessRedirectPath({ status: "unavailable", reason: "auth_service" }), "/setup-required?reason=auth_service");
  assert.equal(ownerAccessRedirectPath({ status: "unavailable", reason: "profile_lookup" }), "/setup-required?reason=profile_lookup");
});
