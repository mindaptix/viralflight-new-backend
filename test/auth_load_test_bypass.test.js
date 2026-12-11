import assert from "node:assert/strict";
import test from "node:test";

import {
  isAuthorizedLoadTest,
  isLoadTestMobile,
} from "../src/application/auth/usecases/AuthUseCases.js";
import { env } from "../src/shared/config/env.js";

test("load-test OTP bypass requires its explicit feature flag", () => {
  const original = env.loadTestOtpBypassEnabled;
  env.loadTestOtpBypassEnabled = false;
  try {
    assert.equal(isLoadTestMobile("+919990000000"), false);
  } finally {
    env.loadTestOtpBypassEnabled = original;
  }
});

test("load-test OTP bypass accepts only its reserved number range", () => {
  const originalEnabled = env.loadTestOtpBypassEnabled;
  const originalNodeEnv = env.nodeEnv;
  env.loadTestOtpBypassEnabled = true;
  env.nodeEnv = "test";
  try {
    assert.equal(isLoadTestMobile("+919990000000"), true);
    assert.equal(isLoadTestMobile("9990000499"), true);
    assert.equal(isLoadTestMobile("+919876543210"), false);
  } finally {
    env.loadTestOtpBypassEnabled = originalEnabled;
    env.nodeEnv = originalNodeEnv;
  }
});

test("load-test OTP bypass requires the private load-test key", () => {
  const originalEnabled = env.loadTestOtpBypassEnabled;
  const originalNodeEnv = env.nodeEnv;
  const originalToken = env.loadTestAuthToken;
  env.loadTestOtpBypassEnabled = true;
  env.nodeEnv = "staging";
  env.loadTestAuthToken = "private-test-key";
  try {
    assert.equal(isAuthorizedLoadTest("+919990000000", "wrong-key"), false);
    assert.equal(isAuthorizedLoadTest("+919990000000", "private-test-key"), true);
  } finally {
    env.loadTestOtpBypassEnabled = originalEnabled;
    env.nodeEnv = originalNodeEnv;
    env.loadTestAuthToken = originalToken;
  }
});

test("load-test OTP bypass is always disabled in production", () => {
  const originalEnabled = env.loadTestOtpBypassEnabled;
  const originalNodeEnv = env.nodeEnv;
  env.loadTestOtpBypassEnabled = true;
  env.nodeEnv = "production";
  try {
    assert.equal(isLoadTestMobile("+919990000000"), false);
  } finally {
    env.loadTestOtpBypassEnabled = originalEnabled;
    env.nodeEnv = originalNodeEnv;
  }
});
