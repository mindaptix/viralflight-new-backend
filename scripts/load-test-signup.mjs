import { performance } from "node:perf_hooks";

const baseUrl = String(process.env.LOAD_TEST_BASE_URL || "http://127.0.0.1:5000")
  .replace(/\/$/, "");
const count = Number(process.env.LOAD_TEST_USERS || 500);
const otp = process.env.LOAD_TEST_OTP || "654321";
const loadTestKey = process.env.LOAD_TEST_AUTH_TOKEN || "";
const role = process.env.LOAD_TEST_ROLE || "influencer";
const allowRemote =
  String(process.env.ALLOW_REMOTE_LOAD_TEST || "").toLowerCase() === "true";

if (!Number.isInteger(count) || count < 1 || count > 500) {
  throw new Error("LOAD_TEST_USERS must be an integer between 1 and 500");
}

if (!loadTestKey) {
  throw new Error("LOAD_TEST_AUTH_TOKEN is required");
}

const target = new URL(baseUrl);
if (!["127.0.0.1", "localhost", "::1"].includes(target.hostname) && !allowRemote) {
  throw new Error(
    "Remote load tests are disabled. Use a staging URL and explicitly set ALLOW_REMOTE_LOAD_TEST=true."
  );
}

const percentile = (values, p) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

const post = async (path, body) => {
  const startedAt = performance.now();
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-load-test-key": loadTestKey,
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text.slice(0, 300) };
    }
    return {
      ok: response.ok,
      status: response.status,
      durationMs: performance.now() - startedAt,
      payload,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      durationMs: performance.now() - startedAt,
      payload: { error: error.message },
    };
  }
};

const users = Array.from({ length: count }, (_, index) => ({
  mobile: `+9199900${String(index).padStart(5, "0")}`,
  role,
}));

const failures = [];
const durations = [];
const startedAt = performance.now();

console.log(`Starting ${count} concurrent signup flows against ${baseUrl}`);
console.log("Twilio will not be contacted when the server's test-only bypass is enabled.");

const results = await Promise.all(
  users.map(async (user) => {
    const send = await post("/api/v1/auth/send-otp", user);
    durations.push(send.durationMs);
    if (!send.ok) return { user, stage: "send-otp", response: send };

    const verify = await post("/api/v1/auth/verify-otp", { ...user, otp });
    durations.push(verify.durationMs);
    if (!verify.ok || !verify.payload?.accessToken) {
      return { user, stage: "verify-otp", response: verify };
    }
    return null;
  })
);

failures.push(...results.filter(Boolean));
const elapsedMs = performance.now() - startedAt;
const passed = count - failures.length;

console.log("\nSignup load-test result");
console.log(`Users:       ${count}`);
console.log(`Succeeded:   ${passed}`);
console.log(`Failed:      ${failures.length}`);
console.log(`Total time:  ${(elapsedMs / 1000).toFixed(2)}s`);
console.log(`Throughput:  ${(count / (elapsedMs / 1000)).toFixed(2)} completed flows/s`);
console.log(`Request p50: ${percentile(durations, 50).toFixed(1)}ms`);
console.log(`Request p95: ${percentile(durations, 95).toFixed(1)}ms`);
console.log(`Request p99: ${percentile(durations, 99).toFixed(1)}ms`);

if (failures.length > 0) {
  console.log("\nFirst failures:");
  for (const failure of failures.slice(0, 10)) {
    console.log(
      JSON.stringify({
        mobile: failure.user.mobile,
        stage: failure.stage,
        status: failure.response.status,
        response: failure.response.payload,
      })
    );
  }
  process.exitCode = 1;
}
